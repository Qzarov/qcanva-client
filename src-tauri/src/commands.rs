use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_autostart::ManagerExt as AutostartExt;
use tauri_plugin_dialog::DialogExt;

use crate::agent::AgentError;
use crate::agent::cli::{self, AgentInfo, ServiceAction, SetupRequest};
use crate::agent::client;
use crate::tray::{AgentCoordinator, SafeResumeOutcome, safe_resume_with_payload};
use crate::window::MAIN_WINDOW_LABEL;

pub const ALLOWED_COMMANDS: &[&str] = &[
    "status",
    "pause",
    "resume",
    "sync_now",
    "fetch",
    "evict",
    "can_evict",
    "policy",
    "set_mode",
    "folders",
    "subscriptions",
    "set_subscription",
    "set_cleanup",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum QuitDecision {
    /// No setup is running; kill killable CLI children and exit immediately.
    ExitNow,
    /// A setup is in progress; close window, show «Завершаю подключение…»,
    /// kill killable CLI children, and exit once setup finishes.
    WaitForSetup,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WindowCloseDecision {
    /// A tray host is available: keep running in background.
    KeepInTray,
    /// No tray host (or quit requested), while setup is running: wait for setup, then exit.
    WaitForSetupThenExit,
    /// No tray host and no setup running: kill killable CLI children and exit.
    ExitNow,
}

#[derive(Default)]
struct LifecycleInner {
    setup_in_progress: bool,
    quit_requested: bool,
}

#[derive(Clone, Default)]
pub struct CommandState {
    lifecycle: Arc<Mutex<LifecycleInner>>,
}

pub struct SetupBusyGuard {
    lifecycle: Arc<Mutex<LifecycleInner>>,
    on_deferred_exit: Option<Box<dyn FnOnce() + Send + 'static>>,
}

impl Drop for SetupBusyGuard {
    fn drop(&mut self) {
        let should_exit = {
            let mut guard = self.lifecycle.lock().unwrap_or_else(|e| e.into_inner());
            guard.setup_in_progress = false;
            guard.quit_requested
        };
        if should_exit && let Some(cb) = self.on_deferred_exit.take() {
            cb();
        }
    }
}

impl CommandState {
    pub fn try_acquire_setup_guard(&self) -> Result<SetupBusyGuard, AgentError> {
        self.try_acquire_setup_guard_with_exit(|| {})
    }

    pub fn try_acquire_setup_guard_with_exit<F>(
        &self,
        on_deferred_exit: F,
    ) -> Result<SetupBusyGuard, AgentError>
    where
        F: FnOnce() + Send + 'static,
    {
        let mut guard = self.lifecycle.lock().unwrap_or_else(|e| e.into_inner());
        if guard.setup_in_progress {
            return Err(AgentError::new("busy", "setup is already in progress"));
        }
        if guard.quit_requested {
            return Err(AgentError::new("shutting_down", "application is exiting"));
        }
        guard.setup_in_progress = true;
        Ok(SetupBusyGuard {
            lifecycle: Arc::clone(&self.lifecycle),
            on_deferred_exit: Some(Box::new(on_deferred_exit)),
        })
    }

    pub fn request_quit(&self) -> QuitDecision {
        let mut guard = self.lifecycle.lock().unwrap_or_else(|e| e.into_inner());
        guard.quit_requested = true;
        if guard.setup_in_progress {
            QuitDecision::WaitForSetup
        } else {
            QuitDecision::ExitNow
        }
    }

    pub fn on_last_window_closed(&self, tray_available: bool) -> WindowCloseDecision {
        let mut guard = self.lifecycle.lock().unwrap_or_else(|e| e.into_inner());
        if guard.quit_requested {
            return if guard.setup_in_progress {
                WindowCloseDecision::WaitForSetupThenExit
            } else {
                WindowCloseDecision::ExitNow
            };
        }
        if tray_available {
            return WindowCloseDecision::KeepInTray;
        }
        guard.quit_requested = true;
        if guard.setup_in_progress {
            WindowCloseDecision::WaitForSetupThenExit
        } else {
            WindowCloseDecision::ExitNow
        }
    }

    pub fn is_quit_requested(&self) -> bool {
        self.lifecycle
            .lock()
            .map(|g| g.quit_requested)
            .unwrap_or(false)
    }
}

pub fn build_info_value(info: AgentInfo, shell_version: &str) -> Result<Value, AgentError> {
    let mut val = serde_json::to_value(info).map_err(|err| {
        AgentError::new(
            "invalid_response",
            format!("failed to serialize agent info: {err}"),
        )
    })?;
    if let Some(obj) = val.as_object_mut() {
        obj.insert(
            "shell_version".to_string(),
            Value::String(shell_version.to_string()),
        );
    }
    Ok(val)
}

pub fn parse_service_action(action: &str) -> Result<ServiceAction, AgentError> {
    match action {
        "start" => Ok(ServiceAction::Start),
        "stop" => Ok(ServiceAction::Stop),
        _ => Err(AgentError::new(
            "invalid_action",
            format!("unsupported service action '{action}'; expected 'start' or 'stop'"),
        )),
    }
}

pub fn build_request_payload(
    cmd: &str,
    args: Option<Map<String, Value>>,
) -> Result<Value, AgentError> {
    if !ALLOWED_COMMANDS.contains(&cmd) {
        return Err(AgentError::new(
            "forbidden",
            format!("command '{cmd}' is not allowed"),
        ));
    }
    // `resume` refuses `confirm` (must use `desktop_resume_confirmed`) and otherwise
    // always sends strictly {"cmd":"resume"} so caller-supplied args cannot bypass a
    // mass-deletion guard stop that trips between `status` and `resume`.
    if cmd == "resume" {
        if let Some(ref map) = args
            && map.keys().any(|k| k.eq_ignore_ascii_case("confirm"))
        {
            return Err(AgentError::new(
                "forbidden",
                "confirmed resume must use desktop_resume_confirmed",
            ));
        }
        return Ok(json!({ "cmd": "resume" }));
    }
    let mut obj = args.unwrap_or_default();
    // Strip any case-variant `cmd` keys before inserting the allow-listed command.
    obj.retain(|k, _| !k.eq_ignore_ascii_case("cmd"));
    obj.insert("cmd".to_string(), Value::String(cmd.to_string()));
    Ok(Value::Object(obj))
}

pub fn execute_request_on_socket(
    sock: &Path,
    cmd: &str,
    args: Option<Map<String, Value>>,
) -> Result<Value, AgentError> {
    let payload = build_request_payload(cmd, args)?;
    if cmd == "resume" {
        return match safe_resume_with_payload(sock, &payload) {
            SafeResumeOutcome::Resumed(val) => Ok(val),
            SafeResumeOutcome::BlockedByGuard { reason, .. } => {
                Err(AgentError::new("guard_stop", reason))
            }
            SafeResumeOutcome::Error(err) => Err(err),
        };
    }
    client::request(sock, &payload)
}

pub fn execute_resume_confirmed_on_socket(
    sock: &Path,
    pause_id: &str,
) -> Result<Value, AgentError> {
    if pause_id.trim().is_empty() {
        return Err(AgentError::new(
            "invalid_request",
            "pauseId must not be empty",
        ));
    }
    client::request_with_feature_check(
        sock,
        "pause",
        &json!({ "cmd": "resume", "confirm": pause_id }),
    )
}

pub fn execute_restore_missing_on_socket(
    sock: &Path,
    pause_id: &str,
) -> Result<Value, AgentError> {
    if pause_id.trim().is_empty() {
        return Err(AgentError::new(
            "invalid_request",
            "pauseId must not be empty",
        ));
    }
    client::request_with_feature_check(
        sock,
        "pause",
        &json!({ "cmd": "restore_missing", "pause_id": pause_id }),
    )
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct DiskInfo {
    pub total: u64,
    pub free: u64,
}

pub fn resolve_disk_existing_path(path: &Path) -> Result<PathBuf, AgentError> {
    if !path.is_absolute() {
        return Err(AgentError::new("invalid_request", "path must be absolute"));
    }
    let mut cur = path.to_path_buf();
    loop {
        if cur.exists() {
            return Ok(cur);
        }
        if !cur.pop() {
            return Err(AgentError::new(
                "not_found",
                "no existing parent directory found for path",
            ));
        }
    }
}

#[cfg(unix)]
fn query_disk_statvfs(path: &Path) -> Result<DiskInfo, AgentError> {
    use std::ffi::CString;
    use std::mem::MaybeUninit;
    use std::os::unix::ffi::OsStrExt;

    let existing = resolve_disk_existing_path(path)?;
    let c_path = CString::new(existing.as_os_str().as_bytes())
        .map_err(|_| AgentError::new("invalid_request", "path contains NUL byte"))?;
    let mut stat = MaybeUninit::<libc::statvfs>::uninit();
    // SAFETY: `c_path` is a valid NUL-terminated C string and `stat` points to valid memory.
    let rc = unsafe { libc::statvfs(c_path.as_ptr(), stat.as_mut_ptr()) };
    if rc != 0 {
        let err = std::io::Error::last_os_error();
        return Err(AgentError::new(
            "io_error",
            format!("statvfs failed: {err}"),
        ));
    }
    // SAFETY: `statvfs` succeeded and initialized `stat`.
    let stat = unsafe { stat.assume_init() };
    #[allow(clippy::unnecessary_cast)]
    let block_size = if stat.f_frsize > 0 {
        stat.f_frsize as u64
    } else {
        stat.f_bsize as u64
    };
    #[allow(clippy::unnecessary_cast)]
    let total = (stat.f_blocks as u64).saturating_mul(block_size);
    #[allow(clippy::unnecessary_cast)]
    let free = (stat.f_bavail as u64).saturating_mul(block_size);
    Ok(DiskInfo { total, free })
}

pub fn execute_disk_with<F>(
    coordinator: &AgentCoordinator,
    path: Option<&str>,
    info_fn: F,
) -> Result<DiskInfo, AgentError>
where
    F: FnOnce() -> Result<AgentInfo, AgentError>,
{
    #[cfg(not(unix))]
    {
        let _ = (coordinator, path, info_fn);
        Err(AgentError::new(
            "unsupported",
            "disk space query is not supported on this platform",
        ))
    }

    #[cfg(unix)]
    {
        let target = if let Some(p) = path.map(str::trim).filter(|s| !s.is_empty()) {
            let pb = PathBuf::from(p);
            if !pb.is_absolute() {
                return Err(AgentError::new("invalid_request", "path must be absolute"));
            }
            pb
        } else if let Some(root) = coordinator.root().filter(|r| !r.is_empty()) {
            PathBuf::from(root)
        } else {
            let info = info_fn()?;
            let chosen = if info.is_configured_and_signed_in() {
                info.root
                    .filter(|r| !r.is_empty())
                    .or_else(|| info.default_root.filter(|r| !r.is_empty()))
            } else {
                info.default_root.filter(|r| !r.is_empty())
            };
            let root = chosen.ok_or_else(|| {
                AgentError::new("not_found", "sync root and default root are unavailable")
            })?;
            PathBuf::from(root)
        };
        query_disk_statvfs(&target)
    }
}

pub fn execute_logout_with<F>(coord: &AgentCoordinator, logout_fn: F) -> Result<Value, AgentError>
where
    F: FnOnce() -> Result<cli::LogoutResult, AgentError>,
{
    let result = match logout_fn() {
        Ok(res) => res,
        Err(err) => {
            coord.refresh_info(false);
            return Err(err);
        }
    };
    coord.on_logged_out();
    serde_json::to_value(result).map_err(|err| {
        AgentError::new(
            "invalid_response",
            format!("failed to serialize logout result: {err}"),
        )
    })
}

pub fn resolve_open_folder_target(
    root: &Path,
    requested: Option<&str>,
) -> Result<PathBuf, AgentError> {
    let canonical_root = fs::canonicalize(root).map_err(|err| {
        AgentError::new("not_found", format!("sync folder does not exist: {err}"))
    })?;
    if !canonical_root.is_dir() {
        return Err(AgentError::new("forbidden", "sync root is not a directory"));
    }

    let Some(req_str) = requested.filter(|s| !s.is_empty()) else {
        return Ok(canonical_root);
    };

    let req_path = Path::new(req_str);
    let candidate = if req_path.is_absolute() {
        req_path.to_path_buf()
    } else {
        canonical_root.join(req_path)
    };

    // Resolve all symlinks and `..` before checking containment.
    let canonical_target = fs::canonicalize(&candidate).map_err(|_| {
        AgentError::new(
            "forbidden",
            "requested path is not an accessible folder inside the sync root",
        )
    })?;

    if !canonical_target.starts_with(&canonical_root) {
        return Err(AgentError::new(
            "forbidden",
            "requested path is outside the sync root",
        ));
    }
    if !canonical_target.is_dir() {
        return Err(AgentError::new(
            "forbidden",
            "only folders inside the sync root can be opened",
        ));
    }

    Ok(canonical_target)
}

pub fn resolve_dialog_start_dir(default: Option<&str>) -> Option<PathBuf> {
    let trimmed = default.map(str::trim).filter(|s| !s.is_empty())?;
    let mut cur = PathBuf::from(trimmed);
    loop {
        if cur.is_dir() {
            return Some(cur);
        }
        if !cur.pop() {
            return None;
        }
    }
}

fn resolve_socket(coordinator: &AgentCoordinator) -> Result<PathBuf, AgentError> {
    resolve_socket_with(coordinator, cli::info)
}

pub fn resolve_socket_with<F>(
    coordinator: &AgentCoordinator,
    info_fn: F,
) -> Result<PathBuf, AgentError>
where
    F: FnOnce() -> Result<AgentInfo, AgentError>,
{
    if let Some(sock) = coordinator.socket() {
        return Ok(sock);
    }
    let gen_before = coordinator.paths_gen();
    let info = info_fn()?;
    if !info.is_configured_and_signed_in() {
        return Err(AgentError::new(
            "not_configured",
            "qspace-agent is not configured",
        ));
    }
    let sock = info
        .socket
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .ok_or_else(|| AgentError::new("not_running", "qspace-agent service is not running"))?;
    if !coordinator.update_paths_if_gen(
        gen_before,
        Some(sock.clone()),
        info.root.filter(|r| !r.is_empty()),
    ) {
        return coordinator
            .socket()
            .ok_or_else(|| AgentError::new("not_configured", "qspace-agent is not configured"));
    }
    Ok(sock)
}

fn resolve_sync_root(coordinator: &AgentCoordinator) -> Result<PathBuf, AgentError> {
    resolve_sync_root_with(coordinator, cli::info)
}

pub fn resolve_sync_root_with<F>(
    coordinator: &AgentCoordinator,
    info_fn: F,
) -> Result<PathBuf, AgentError>
where
    F: FnOnce() -> Result<AgentInfo, AgentError>,
{
    if let Some(root) = coordinator.root().filter(|r| !r.is_empty()) {
        return Ok(PathBuf::from(root));
    }
    let gen_before = coordinator.paths_gen();
    let info = info_fn()?;
    if !info.is_configured_and_signed_in() {
        return Err(AgentError::new(
            "not_configured",
            "qspace-agent is not configured",
        ));
    }
    let root = info
        .root
        .filter(|r| !r.is_empty())
        .ok_or_else(|| AgentError::new("not_configured", "sync folder is not configured"))?;
    if !coordinator.update_paths_if_gen(
        gen_before,
        info.socket.filter(|s| !s.is_empty()).map(PathBuf::from),
        Some(root.clone()),
    ) {
        return coordinator
            .root()
            .filter(|r| !r.is_empty())
            .map(PathBuf::from)
            .ok_or_else(|| AgentError::new("not_configured", "qspace-agent is not configured"));
    }
    Ok(PathBuf::from(root))
}

pub fn execute_setup_with<F>(coord: &AgentCoordinator, setup_fn: F) -> Result<Value, AgentError>
where
    F: FnOnce() -> Result<cli::SetupResult, AgentError>,
{
    let result = match setup_fn() {
        Ok(res) => res,
        Err(err) => {
            if err.code == "start_failed" {
                coord.refresh_info(false);
            }
            return Err(err);
        }
    };
    let sock = (!result.socket.is_empty()).then(|| PathBuf::from(&result.socket));
    let root = (!result.root.is_empty()).then(|| result.root.clone());
    coord.update_paths(sock, root);
    coord.refresh_info(true);
    serde_json::to_value(result).map_err(|err| {
        AgentError::new(
            "invalid_response",
            format!("failed to serialize setup result: {err}"),
        )
    })
}

pub fn execute_service_with<F>(
    coord: &AgentCoordinator,
    action: ServiceAction,
    service_fn: F,
) -> Result<Value, AgentError>
where
    F: FnOnce(ServiceAction) -> Result<cli::ServiceResult, AgentError>,
{
    let result = service_fn(action)?;
    coord.refresh_info(action == ServiceAction::Start);
    serde_json::to_value(result).map_err(|err| {
        AgentError::new(
            "invalid_response",
            format!("failed to serialize service result: {err}"),
        )
    })
}

async fn run_blocking<T, F>(f: F) -> Result<T, AgentError>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, AgentError> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|err| AgentError::new("internal_error", format!("worker task failed: {err}")))?
}

#[tauri::command]
pub async fn desktop_info(
    app: AppHandle,
    coordinator: State<'_, AgentCoordinator>,
) -> Result<Value, AgentError> {
    coordinator.note_activity();
    let shell_version = app.package_info().version.to_string();
    run_blocking(move || {
        let info = cli::info()?;
        build_info_value(info, &shell_version)
    })
    .await
}

#[tauri::command]
pub async fn desktop_setup(
    app: AppHandle,
    request: SetupRequest,
    state: State<'_, CommandState>,
    coordinator: State<'_, AgentCoordinator>,
) -> Result<Value, AgentError> {
    let app_for_exit = app.clone();
    let guard = state.try_acquire_setup_guard_with_exit(move || {
        cli::kill_and_wait_killable_children();
        app_for_exit.exit(0);
    })?;
    let coord = coordinator.inner().clone();
    run_blocking(move || {
        let _busy = guard;
        execute_setup_with(&coord, || cli::setup(request))
    })
    .await
}

#[tauri::command]
pub async fn desktop_service(
    action: String,
    coordinator: State<'_, AgentCoordinator>,
) -> Result<Value, AgentError> {
    let parsed = parse_service_action(&action)?;
    let coord = coordinator.inner().clone();
    run_blocking(move || execute_service_with(&coord, parsed, cli::service)).await
}

#[tauri::command]
pub async fn desktop_request(
    cmd: String,
    args: Option<Map<String, Value>>,
    coordinator: State<'_, AgentCoordinator>,
) -> Result<Value, AgentError> {
    // Reject disallowed commands (and `resume` with `confirm`) before touching the CLI or socket.
    let _ = build_request_payload(&cmd, args.clone())?;
    coordinator.note_activity();
    let coord = coordinator.inner().clone();
    run_blocking(move || {
        let sock = resolve_socket(&coord)?;
        execute_request_on_socket(&sock, &cmd, args)
    })
    .await
}

#[tauri::command]
pub async fn desktop_pick_folder(
    app: AppHandle,
    default: Option<String>,
) -> Result<Option<String>, AgentError> {
    run_blocking(move || {
        let mut builder = app.dialog().file();
        if let Some(dir) = resolve_dialog_start_dir(default.as_deref()) {
            builder = builder.set_directory(dir);
        }
        if let Some(win) = app.get_webview_window(MAIN_WINDOW_LABEL) {
            builder = builder.set_parent(&win);
        }
        let picked = builder
            .blocking_pick_folder()
            .and_then(|fp| fp.into_path().ok())
            .map(|p| p.to_string_lossy().into_owned());
        Ok(picked)
    })
    .await
}

#[tauri::command]
pub async fn desktop_open_folder(
    path: Option<String>,
    coordinator: State<'_, AgentCoordinator>,
) -> Result<(), AgentError> {
    coordinator.note_activity();
    let coord = coordinator.inner().clone();
    run_blocking(move || {
        let root = resolve_sync_root(&coord)?;
        let target = resolve_open_folder_target(&root, path.as_deref())?;
        tauri_plugin_opener::open_path(&target, None::<&str>)
            .map_err(|err| AgentError::new("open_failed", format!("failed to open folder: {err}")))
    })
    .await
}

#[tauri::command]
pub async fn desktop_autostart_get(app: AppHandle) -> Result<bool, AgentError> {
    run_blocking(move || {
        app.autolaunch()
            .is_enabled()
            .map_err(|err| AgentError::new("autostart_error", err.to_string()))
    })
    .await
}

#[tauri::command]
pub async fn desktop_autostart_set(app: AppHandle, enabled: bool) -> Result<bool, AgentError> {
    run_blocking(move || {
        let manager = app.autolaunch();
        if enabled {
            manager.enable()
        } else {
            manager.disable()
        }
        .map_err(|err| AgentError::new("autostart_error", err.to_string()))?;
        manager
            .is_enabled()
            .map_err(|err| AgentError::new("autostart_error", err.to_string()))
    })
    .await
}

#[tauri::command]
pub async fn desktop_disk(
    path: Option<String>,
    coordinator: State<'_, AgentCoordinator>,
) -> Result<DiskInfo, AgentError> {
    let coord = coordinator.inner().clone();
    run_blocking(move || execute_disk_with(&coord, path.as_deref(), cli::info)).await
}

#[tauri::command]
pub async fn desktop_resume_confirmed(
    pause_id: String,
    coordinator: State<'_, AgentCoordinator>,
) -> Result<Value, AgentError> {
    if pause_id.trim().is_empty() {
        return Err(AgentError::new(
            "invalid_request",
            "pauseId must not be empty",
        ));
    }
    coordinator.note_activity();
    let coord = coordinator.inner().clone();
    run_blocking(move || {
        let sock = resolve_socket(&coord)?;
        execute_resume_confirmed_on_socket(&sock, &pause_id)
    })
    .await
}

#[tauri::command]
pub async fn desktop_restore_missing(
    pause_id: String,
    coordinator: State<'_, AgentCoordinator>,
) -> Result<Value, AgentError> {
    if pause_id.trim().is_empty() {
        return Err(AgentError::new(
            "invalid_request",
            "pauseId must not be empty",
        ));
    }
    coordinator.note_activity();
    let coord = coordinator.inner().clone();
    run_blocking(move || {
        let sock = resolve_socket(&coord)?;
        execute_restore_missing_on_socket(&sock, &pause_id)
    })
    .await
}

#[tauri::command]
pub async fn desktop_logout(
    coordinator: State<'_, AgentCoordinator>,
) -> Result<Value, AgentError> {
    let coord = coordinator.inner().clone();
    run_blocking(move || execute_logout_with(&coord, cli::logout)).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use tempfile::tempdir;

    #[test]
    fn set_cleanup_is_in_the_allow_list_and_not_clamped_by_the_shell() {
        assert!(ALLOWED_COMMANDS.contains(&"set_cleanup"));
        let mut args = Map::new();
        args.insert("minutes".into(), json!(60));
        assert_eq!(
            build_request_payload("set_cleanup", Some(args)).unwrap(),
            json!({ "cmd": "set_cleanup", "minutes": 60 })
        );
        // Out-of-range minutes are passed through: refusing them (`invalid_minutes`) is the service's job.
        let mut too_much = Map::new();
        too_much.insert("minutes".into(), json!(121));
        assert_eq!(
            build_request_payload("set_cleanup", Some(too_much)).unwrap(),
            json!({ "cmd": "set_cleanup", "minutes": 121 })
        );
        let mut negative = Map::new();
        negative.insert("minutes".into(), json!(-5));
        assert_eq!(
            build_request_payload("set_cleanup", Some(negative)).unwrap(),
            json!({ "cmd": "set_cleanup", "minutes": -5 })
        );
    }

    #[test]
    fn build_request_payload_enforces_allowlist_and_prevents_cmd_override() {
        for &cmd in ALLOWED_COMMANDS {
            let val = build_request_payload(cmd, None).unwrap();
            assert_eq!(val, json!({ "cmd": cmd }));
        }

        for forbidden in ["shutdown", "set_policy", "subscribe", "", "STATUS", "reset"] {
            let err = build_request_payload(forbidden, None).unwrap_err();
            assert_eq!(err.code, "forbidden", "expected forbidden for {forbidden}");
        }

        // args.cmd and case-variant cmd keys MUST NOT override or remain alongside cmd
        let mut args = Map::new();
        args.insert("cmd".into(), json!("shutdown"));
        args.insert("CMD".into(), json!("shutdown"));
        args.insert("Cmd".into(), json!("set_policy"));
        args.insert("path".into(), json!("notes/a.md"));
        let val = build_request_payload("fetch", Some(args)).unwrap();
        assert_eq!(val, json!({ "cmd": "fetch", "path": "notes/a.md" }));

        // resume without confirm strips other extra args and sends strictly {"cmd":"resume"}
        let mut resume_args = Map::new();
        resume_args.insert("force".into(), json!(true));
        resume_args.insert("CMD".into(), json!("shutdown"));
        let resume_val = build_request_payload("resume", Some(resume_args)).unwrap();
        assert_eq!(resume_val, json!({ "cmd": "resume" }));

        // set_cleanup is allowed and carries `minutes` through untouched; the service refuses values outside 0..=120.
        for minutes in [json!(0), json!(15), json!(120), json!(121), json!(-1), json!(100000)] {
            let mut args = Map::new();
            args.insert("minutes".into(), minutes.clone());
            args.insert("CMD".into(), json!("shutdown"));
            let val = build_request_payload("set_cleanup", Some(args)).unwrap();
            assert_eq!(val, json!({ "cmd": "set_cleanup", "minutes": minutes }));
        }

        // restore_missing and resume with confirm MUST be refused by desktop_request allow-list
        assert_eq!(
            build_request_payload("restore_missing", None)
                .unwrap_err()
                .code,
            "forbidden"
        );
        for key in ["confirm", "CONFIRM", "Confirm"] {
            let mut confirm_args = Map::new();
            confirm_args.insert(key.into(), json!("pause-123"));
            assert_eq!(
                build_request_payload("resume", Some(confirm_args))
                    .unwrap_err()
                    .code,
                "forbidden",
                "resume with {key} must be forbidden"
            );
        }
    }

    #[test]
    fn build_info_value_adds_shell_version() {
        let info = AgentInfo {
            version: "0.5.0".into(),
            configured: true,
            signed_in: true,
            autostart: false,
            running: true,
            socket: Some("/tmp/agent.sock".into()),
            root: Some("/home/u/Q Space".into()),
            node_id: Some("node-1".into()),
            name: Some("Laptop".into()),
            hub_url: Some("https://hub.example".into()),
            email: Some("u@example.com".into()),
            default_root: Some("/home/u/Q Space".into()),
        };
        let val = build_info_value(info, "2.2.0").unwrap();
        assert_eq!(val["version"], "0.5.0");
        assert_eq!(val["shell_version"], "2.2.0");
        assert_eq!(val["configured"], true);
        assert_eq!(val["root"], "/home/u/Q Space");
    }

    #[test]
    fn parse_service_action_accepts_start_and_stop_only() {
        assert_eq!(parse_service_action("start").unwrap(), ServiceAction::Start);
        assert_eq!(parse_service_action("stop").unwrap(), ServiceAction::Stop);
        assert_eq!(
            parse_service_action("restart").unwrap_err().code,
            "invalid_action"
        );
        assert_eq!(parse_service_action("").unwrap_err().code, "invalid_action");
    }

    #[test]
    fn setup_concurrency_gate_rejects_second_call_with_busy_until_drop() {
        let state = CommandState::default();
        let guard = state.try_acquire_setup_guard().unwrap();
        let err = state.try_acquire_setup_guard().err().unwrap();
        assert_eq!(err.code, "busy");
        drop(guard);
        let _guard2 = state.try_acquire_setup_guard().unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn execute_request_on_socket_handles_normal_forbidden_and_safe_resume() {
        use std::io::{BufRead, BufReader, Write};
        use std::os::unix::net::UnixListener;
        use std::thread;
        use std::time::Duration;

        let dir = tempdir().unwrap();

        // 1. Disallowed command fails with forbidden without touching socket.
        let missing_sock = dir.path().join("missing.sock");
        assert_eq!(
            execute_request_on_socket(&missing_sock, "shutdown", None)
                .unwrap_err()
                .code,
            "forbidden"
        );
        assert_eq!(
            execute_request_on_socket(&missing_sock, "set_policy", None)
                .unwrap_err()
                .code,
            "forbidden"
        );

        // 2. Normal allowed command with args and attempted cmd override.
        let sock_ok = dir.path().join("ok.sock");
        let l_ok = UnixListener::bind(&sock_ok).unwrap();
        let srv_ok = thread::spawn(move || {
            let (mut stream, _) = l_ok.accept().unwrap();
            let mut line = String::new();
            BufReader::new(stream.try_clone().unwrap())
                .read_line(&mut line)
                .unwrap();
            let req: Value = serde_json::from_str(&line).unwrap();
            assert_eq!(req["cmd"], "fetch");
            assert_eq!(req["path"], "docs/a.md");
            writeln!(stream, r#"{{"ok":true,"queued":true}}"#).unwrap();
        });
        let mut args = Map::new();
        args.insert("cmd".into(), json!("shutdown"));
        args.insert("path".into(), json!("docs/a.md"));
        let res = execute_request_on_socket(&sock_ok, "fetch", Some(args)).unwrap();
        assert_eq!(res["queued"], true);
        srv_ok.join().unwrap();

        // 3. `resume` under mass-deletion guard stop -> does NOT send resume, returns guard_stop.
        let sock_guard = dir.path().join("guard.sock");
        let l_guard = UnixListener::bind(&sock_guard).unwrap();
        let srv_guard = thread::spawn(move || {
            let (mut stream, _) = l_guard.accept().unwrap();
            let mut line = String::new();
            BufReader::new(stream.try_clone().unwrap())
                .read_line(&mut line)
                .unwrap();
            let req: Value = serde_json::from_str(&line).unwrap();
            assert_eq!(req["cmd"], "status");
            writeln!(
                stream,
                r#"{{"ok":true,"paused":true,"reason":"mass deletion guard: 42 files"}}"#
            )
            .unwrap();
            l_guard.set_nonblocking(true).unwrap();
            thread::sleep(Duration::from_millis(50));
            assert!(
                l_guard.accept().is_err(),
                "resume must not be sent on guard stop"
            );
        });
        let err = execute_request_on_socket(&sock_guard, "resume", None).unwrap_err();
        assert_eq!(err.code, "guard_stop");
        assert_eq!(err.message, "mass deletion guard: 42 files");
        srv_guard.join().unwrap();

        // 4. `resume` when paused by user -> sends status then resume.
        let sock_user = dir.path().join("user.sock");
        let l_user = UnixListener::bind(&sock_user).unwrap();
        let srv_user = thread::spawn(move || {
            let (mut s1, _) = l_user.accept().unwrap();
            let mut line = String::new();
            BufReader::new(s1.try_clone().unwrap())
                .read_line(&mut line)
                .unwrap();
            assert_eq!(
                serde_json::from_str::<Value>(&line).unwrap()["cmd"],
                "status"
            );
            writeln!(
                s1,
                r#"{{"ok":true,"paused":true,"reason":"paused by user"}}"#
            )
            .unwrap();

            let (mut s2, _) = l_user.accept().unwrap();
            line.clear();
            BufReader::new(s2.try_clone().unwrap())
                .read_line(&mut line)
                .unwrap();
            assert_eq!(
                serde_json::from_str::<Value>(&line).unwrap(),
                json!({ "cmd": "resume" })
            );
            writeln!(s2, r#"{{"ok":true,"paused":false}}"#).unwrap();
        });
        let mut extra_resume_args = Map::new();
        extra_resume_args.insert("force".into(), json!(true));
        let resumed =
            execute_request_on_socket(&sock_user, "resume", Some(extra_resume_args)).unwrap();
        assert_eq!(resumed["paused"], false);
        srv_user.join().unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn resolve_open_folder_target_restricts_to_dirs_inside_root_and_blocks_symlink_escape() {
        use std::os::unix::fs::symlink;

        let dir = tempdir().unwrap();
        let root = dir.path().join("qspace");
        let sub = root.join("projects/alpha");
        let file_inside = root.join("readme.txt");
        let outside_dir = dir.path().join("outside");
        let sibling_prefix = dir.path().join("qspace-evil");

        fs::create_dir_all(&sub).unwrap();
        fs::write(&file_inside, b"hello").unwrap();
        fs::create_dir_all(&outside_dir).unwrap();
        fs::create_dir_all(&sibling_prefix).unwrap();

        let link_inside_dir = root.join("link_sub");
        let link_inside_file = root.join("link_file");
        let link_escape = root.join("link_escape");
        symlink(&sub, &link_inside_dir).unwrap();
        symlink(&file_inside, &link_inside_file).unwrap();
        symlink(&outside_dir, &link_escape).unwrap();

        let canon_root = fs::canonicalize(&root).unwrap();
        let canon_sub = fs::canonicalize(&sub).unwrap();

        // Allowed: None, "", relative subdir, absolute subdir, symlink to subdir inside root
        assert_eq!(resolve_open_folder_target(&root, None).unwrap(), canon_root);
        assert_eq!(
            resolve_open_folder_target(&root, Some("")).unwrap(),
            canon_root
        );
        assert_eq!(
            resolve_open_folder_target(&root, Some("projects/alpha")).unwrap(),
            canon_sub
        );
        assert_eq!(
            resolve_open_folder_target(&root, Some(sub.to_str().unwrap())).unwrap(),
            canon_sub
        );
        assert_eq!(
            resolve_open_folder_target(&root, Some(link_inside_dir.to_str().unwrap())).unwrap(),
            canon_sub
        );

        // Forbidden: outside dir, traversal, sibling prefix, file, symlink to outside, symlink to file, missing
        for bad in [
            outside_dir.to_str().unwrap().to_string(),
            sibling_prefix.to_str().unwrap().to_string(),
            "../outside".to_string(),
            file_inside.to_str().unwrap().to_string(),
            "readme.txt".to_string(),
            link_escape.to_str().unwrap().to_string(),
            "link_escape".to_string(),
            link_inside_file.to_str().unwrap().to_string(),
            "does/not/exist".to_string(),
            "/definitely/not/existing/qspace_test_path".to_string(),
        ] {
            let err = resolve_open_folder_target(&root, Some(&bad)).unwrap_err();
            assert_eq!(err.code, "forbidden", "expected forbidden for {bad}");
        }
    }

    #[test]
    fn resolve_dialog_start_dir_walks_up_to_existing_directory() {
        let dir = tempdir().unwrap();
        let existing = dir.path().join("existing");
        fs::create_dir_all(&existing).unwrap();
        let nested_missing = existing.join("Q Space/nested");

        assert_eq!(
            resolve_dialog_start_dir(Some(existing.to_str().unwrap())),
            Some(existing.clone())
        );
        assert_eq!(
            resolve_dialog_start_dir(Some(nested_missing.to_str().unwrap())),
            Some(existing)
        );
        assert_eq!(resolve_dialog_start_dir(None), None);
        assert_eq!(resolve_dialog_start_dir(Some("   ")), None);
    }

    #[test]
    fn resolve_socket_and_sync_root_treat_signed_out_as_not_configured() {
        let signed_out_info = || {
            Ok(AgentInfo {
                version: "0.5.0".into(),
                configured: true,
                signed_in: false,
                autostart: false,
                running: false,
                socket: Some("/tmp/agent.sock".into()),
                root: Some("/home/u/Q Space".into()),
                node_id: Some("n1".into()),
                name: Some("PC".into()),
                hub_url: Some("https://hub.example".into()),
                email: None,
                default_root: None,
            })
        };

        let (coord, _probe) = AgentCoordinator::for_test();
        let sock_err = resolve_socket_with(&coord, signed_out_info).unwrap_err();
        assert_eq!(sock_err.code, "not_configured");
        assert_eq!(coord.socket(), None);
        assert_eq!(coord.root(), None);

        let root_err = resolve_sync_root_with(&coord, signed_out_info).unwrap_err();
        assert_eq!(root_err.code, "not_configured");
        assert_eq!(coord.socket(), None);
        assert_eq!(coord.root(), None);
    }

    #[test]
    fn execute_setup_triggers_refresh_on_start_failed_and_restart_on_success() {
        let (coord, probe) = AgentCoordinator::for_test();

        let err = execute_setup_with(&coord, || {
            Err(AgentError::new("start_failed", "systemd failed"))
        })
        .unwrap_err();
        assert_eq!(err.code, "start_failed");
        assert_eq!(probe.drain_refresh_flags(), vec![false]);

        let err_other =
            execute_setup_with(&coord, || Err(AgentError::new("auth_failed", "bad token")))
                .unwrap_err();
        assert_eq!(err_other.code, "auth_failed");
        assert_eq!(probe.drain_refresh_flags(), Vec::<bool>::new());

        let val = execute_setup_with(&coord, || {
            Ok(cli::SetupResult {
                node_id: "n1".into(),
                name: "PC".into(),
                root: "/home/u/Q Space".into(),
                socket: "/tmp/s.sock".into(),
                started: "systemd".into(),
                autostart: true,
            })
        })
        .unwrap();
        assert_eq!(val["node_id"], "n1");
        assert_eq!(coord.socket(), Some(PathBuf::from("/tmp/s.sock")));
        assert_eq!(coord.root().as_deref(), Some("/home/u/Q Space"));
        assert_eq!(probe.drain_refresh_flags(), vec![true]);
    }

    #[test]
    fn execute_service_requests_watcher_restart_only_on_start() {
        let (coord, probe) = AgentCoordinator::for_test();

        let stop_val = execute_service_with(&coord, ServiceAction::Stop, |_| {
            Ok(cli::ServiceResult { running: false })
        })
        .unwrap();
        assert_eq!(stop_val["running"], false);
        assert_eq!(probe.drain_refresh_flags(), vec![false]);

        let start_val = execute_service_with(&coord, ServiceAction::Start, |_| {
            Ok(cli::ServiceResult { running: true })
        })
        .unwrap();
        assert_eq!(start_val["running"], true);
        assert_eq!(probe.drain_refresh_flags(), vec![true]);
    }

    #[test]
    fn quit_lifecycle_waits_for_setup_rejects_new_setup_and_handles_repeat_quit() {
        use std::sync::atomic::{AtomicUsize, Ordering};

        // Case 1: Quit when idle exits immediately and blocks future setups.
        let idle = CommandState::default();
        assert_eq!(idle.request_quit(), QuitDecision::ExitNow);
        assert!(idle.is_quit_requested());
        assert_eq!(
            idle.try_acquire_setup_guard().err().unwrap().code,
            "shutting_down"
        );

        // Case 2: Quit while setup is running -> WaitForSetup; second quit -> still WaitForSetup;
        // dropping the setup guard fires the deferred exit callback exactly once.
        let busy = CommandState::default();
        let exit_calls = Arc::new(AtomicUsize::new(0));
        let exit_calls_cb = Arc::clone(&exit_calls);
        let guard = busy
            .try_acquire_setup_guard_with_exit(move || {
                exit_calls_cb.fetch_add(1, Ordering::SeqCst);
            })
            .unwrap();

        assert_eq!(busy.request_quit(), QuitDecision::WaitForSetup);
        // Second click on «Выйти» does the same — no forced exit.
        assert_eq!(busy.request_quit(), QuitDecision::WaitForSetup);
        assert_eq!(exit_calls.load(Ordering::SeqCst), 0);

        // Closing the window while waiting for setup must still wait.
        assert_eq!(
            busy.on_last_window_closed(true),
            WindowCloseDecision::WaitForSetupThenExit
        );
        assert_eq!(
            busy.on_last_window_closed(false),
            WindowCloseDecision::WaitForSetupThenExit
        );

        drop(guard);
        assert_eq!(exit_calls.load(Ordering::SeqCst), 1);
        assert_eq!(busy.request_quit(), QuitDecision::ExitNow);
    }

    #[test]
    fn window_close_lifecycle_depends_on_tray_availability_and_setup() {
        use std::sync::atomic::{AtomicBool, Ordering};

        // Tray available & idle -> keep in tray
        let with_tray = CommandState::default();
        assert_eq!(
            with_tray.on_last_window_closed(true),
            WindowCloseDecision::KeepInTray
        );
        assert!(!with_tray.is_quit_requested());

        // No tray & idle -> exit immediately
        let no_tray_idle = CommandState::default();
        assert_eq!(
            no_tray_idle.on_last_window_closed(false),
            WindowCloseDecision::ExitNow
        );
        assert!(no_tray_idle.is_quit_requested());

        // No tray & setup in progress -> wait for setup, then fire deferred exit
        let no_tray_setup = CommandState::default();
        let exited = Arc::new(AtomicBool::new(false));
        let exited_cb = Arc::clone(&exited);
        let guard = no_tray_setup
            .try_acquire_setup_guard_with_exit(move || {
                exited_cb.store(true, Ordering::Release);
            })
            .unwrap();
        assert_eq!(
            no_tray_setup.on_last_window_closed(false),
            WindowCloseDecision::WaitForSetupThenExit
        );
        assert!(!exited.load(Ordering::Acquire));
        drop(guard);
        assert!(exited.load(Ordering::Acquire));
    }

    #[cfg(unix)]
    #[test]
    fn resume_confirmed_and_restore_missing_validate_id_gate_feature_and_pass_error_codes() {
        use std::io::{BufRead, BufReader, Write};
        use std::os::unix::net::UnixListener;
        use std::thread;

        let dir = tempdir().unwrap();
        let missing_sock = dir.path().join("missing.sock");

        // Empty / whitespace pause_id rejected without touching socket.
        for empty in ["", "   ", "\t\n"] {
            assert_eq!(
                execute_resume_confirmed_on_socket(&missing_sock, empty)
                    .unwrap_err()
                    .code,
                "invalid_request"
            );
            assert_eq!(
                execute_restore_missing_on_socket(&missing_sock, empty)
                    .unwrap_err()
                    .code,
                "invalid_request"
            );
        }

        // Old service without "pause" in features receives ONLY status and returns agent_too_old.
        let sock_old = dir.path().join("old.sock");
        let l_old = UnixListener::bind(&sock_old).unwrap();
        let srv_old = thread::spawn(move || {
            for _ in 0..2 {
                let (stream, _) = l_old.accept().unwrap();
                let mut reader = BufReader::new(stream.try_clone().unwrap());
                let mut writer = stream;
                let mut line = String::new();
                reader.read_line(&mut line).unwrap();
                assert_eq!(
                    serde_json::from_str::<Value>(&line).unwrap()["cmd"],
                    "status"
                );
                writeln!(
                    writer,
                    r#"{{"ok":true,"protocol":1,"features":["subscriptions","snapshot"]}}"#
                )
                .unwrap();
                line.clear();
                assert_eq!(
                    reader.read_line(&mut line).unwrap(),
                    0,
                    "old service must not receive follow-up command"
                );
            }
        });
        assert_eq!(
            execute_resume_confirmed_on_socket(&sock_old, "p-1")
                .unwrap_err()
                .code,
            "agent_too_old"
        );
        assert_eq!(
            execute_restore_missing_on_socket(&sock_old, "p-1")
                .unwrap_err()
                .code,
            "agent_too_old"
        );
        srv_old.join().unwrap();

        // New service with "pause" receives exact id unchanged on the same connection,
        // and error codes (stale_pause, not_restorable) survive unchanged.
        let sock_new = dir.path().join("new.sock");
        let l_new = UnixListener::bind(&sock_new).unwrap();
        let srv_new = thread::spawn(move || {
            // 1. resume_confirmed -> stale_pause
            {
                let (stream, _) = l_new.accept().unwrap();
                let mut reader = BufReader::new(stream.try_clone().unwrap());
                let mut writer = stream;
                let mut line = String::new();
                reader.read_line(&mut line).unwrap();
                assert_eq!(
                    serde_json::from_str::<Value>(&line).unwrap()["cmd"],
                    "status"
                );
                writeln!(
                    writer,
                    r#"{{"ok":true,"protocol":1,"features":["subscriptions","snapshot","pause"]}}"#
                )
                .unwrap();
                line.clear();
                reader.read_line(&mut line).unwrap();
                assert_eq!(
                    serde_json::from_str::<Value>(&line).unwrap(),
                    json!({ "cmd": "resume", "confirm": " raw-id-1 " })
                );
                writeln!(
                    writer,
                    r#"{{"ok":false,"code":"stale_pause","error":"pause changed"}}"#
                )
                .unwrap();
            }
            // 2. restore_missing -> not_restorable
            {
                let (stream, _) = l_new.accept().unwrap();
                let mut reader = BufReader::new(stream.try_clone().unwrap());
                let mut writer = stream;
                let mut line = String::new();
                reader.read_line(&mut line).unwrap();
                assert_eq!(
                    serde_json::from_str::<Value>(&line).unwrap()["cmd"],
                    "status"
                );
                writeln!(
                    writer,
                    r#"{{"ok":true,"protocol":1,"features":["pause"]}}"#
                )
                .unwrap();
                line.clear();
                reader.read_line(&mut line).unwrap();
                assert_eq!(
                    serde_json::from_str::<Value>(&line).unwrap(),
                    json!({ "cmd": "restore_missing", "pause_id": "raw-id-2" })
                );
                writeln!(
                    writer,
                    r#"{{"ok":false,"code":"not_restorable","error":"root marker mismatch"}}"#
                )
                .unwrap();
            }
            // 3. restore_missing -> ok with extra fields (e.g. to_download)
            {
                let (stream, _) = l_new.accept().unwrap();
                let mut reader = BufReader::new(stream.try_clone().unwrap());
                let mut writer = stream;
                let mut line = String::new();
                reader.read_line(&mut line).unwrap();
                writeln!(
                    writer,
                    r#"{{"ok":true,"protocol":1,"features":["pause"]}}"#
                )
                .unwrap();
                line.clear();
                reader.read_line(&mut line).unwrap();
                assert_eq!(
                    serde_json::from_str::<Value>(&line).unwrap(),
                    json!({ "cmd": "restore_missing", "pause_id": "id-ok" })
                );
                writeln!(writer, r#"{{"ok":true,"files":12,"to_download":7}}"#).unwrap();
            }
            // 4. unknown service error code (e.g. unreadable) passes through unchanged
            {
                let (stream, _) = l_new.accept().unwrap();
                let mut reader = BufReader::new(stream.try_clone().unwrap());
                let mut writer = stream;
                let mut line = String::new();
                reader.read_line(&mut line).unwrap();
                writeln!(
                    writer,
                    r#"{{"ok":true,"protocol":1,"features":["pause"]}}"#
                )
                .unwrap();
                line.clear();
                reader.read_line(&mut line).unwrap();
                assert_eq!(
                    serde_json::from_str::<Value>(&line).unwrap(),
                    json!({ "cmd": "resume", "confirm": "id-unreadable" })
                );
                writeln!(
                    writer,
                    r#"{{"ok":false,"code":"unreadable","error":"cannot read root"}}"#
                )
                .unwrap();
            }
        });

        let err1 = execute_resume_confirmed_on_socket(&sock_new, " raw-id-1 ").unwrap_err();
        assert_eq!(err1.code, "stale_pause");
        assert_eq!(err1.message, "pause changed");

        let err2 = execute_restore_missing_on_socket(&sock_new, "raw-id-2").unwrap_err();
        assert_eq!(err2.code, "not_restorable");
        assert_eq!(err2.message, "root marker mismatch");

        let ok = execute_restore_missing_on_socket(&sock_new, "id-ok").unwrap();
        assert_eq!(ok["files"], 12);
        assert_eq!(ok["to_download"], 7);

        let err3 = execute_resume_confirmed_on_socket(&sock_new, "id-unreadable").unwrap_err();
        assert_eq!(err3.code, "unreadable");
        assert_eq!(err3.message, "cannot read root");

        srv_new.join().unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn execute_disk_rejects_relative_climbs_missing_parent_and_resolves_default_root() {
        let dir = tempdir().unwrap();
        let parent = dir.path().join("existing");
        fs::create_dir_all(&parent).unwrap();
        let missing_nested = parent.join("QSpace/does/not/exist");

        let (coord, _probe) = AgentCoordinator::for_test();

        // Relative paths (including `../foo`) are rejected.
        for rel in ["relative/dir", "../foo", "."] {
            let rel_err = execute_disk_with(&coord, Some(rel), || {
                unreachable!("info must not be called for relative path")
            })
            .unwrap_err();
            assert_eq!(rel_err.code, "invalid_request", "expected invalid_request for {rel}");
        }

        // Missing nested folder resolves to its existing parent and reports the same filesystem.
        let parent_disk = execute_disk_with(&coord, Some(parent.to_str().unwrap()), || {
            unreachable!("info must not be called when explicit path is given")
        })
        .unwrap();
        let nested_disk =
            execute_disk_with(&coord, Some(missing_nested.to_str().unwrap()), || {
                unreachable!("info must not be called when explicit path is given")
            })
            .unwrap();
        assert!(parent_disk.total > 0);
        assert!(parent_disk.total >= parent_disk.free);
        assert!(nested_disk.free <= nested_disk.total);
        assert_eq!(nested_disk.total, parent_disk.total);
        assert_eq!(
            resolve_disk_existing_path(&missing_nested).unwrap(),
            parent
        );

        // Absolute path with `..` after a missing segment climbs to an existing ancestor.
        let dotdot_missing = parent.join("nonexistent/..");
        let dotdot_disk =
            execute_disk_with(&coord, Some(dotdot_missing.to_str().unwrap()), || {
                unreachable!("info must not be called when explicit path is given")
            })
            .unwrap();
        assert_eq!(dotdot_disk.total, parent_disk.total);
        assert!(dotdot_disk.free <= dotdot_disk.total);

        // Without path: signed out -> uses default_root from info
        let default_root_str = missing_nested.to_string_lossy().into_owned();
        let signed_out_disk = execute_disk_with(&coord, None, || {
            Ok(AgentInfo {
                version: "0.6.0".into(),
                configured: true,
                signed_in: false,
                autostart: false,
                running: false,
                socket: None,
                root: Some("/should/not/be/used".into()),
                node_id: None,
                name: None,
                hub_url: None,
                email: None,
                default_root: Some(default_root_str.clone()),
            })
        })
        .unwrap();
        assert_eq!(signed_out_disk.total, parent_disk.total);

        // Without path: configured & signed in -> uses sync root
        let root_str = parent.to_string_lossy().into_owned();
        let signed_in_disk = execute_disk_with(&coord, None, || {
            Ok(AgentInfo {
                version: "0.6.0".into(),
                configured: true,
                signed_in: true,
                autostart: false,
                running: true,
                socket: Some("/tmp/s.sock".into()),
                root: Some(root_str.clone()),
                node_id: Some("n1".into()),
                name: Some("PC".into()),
                hub_url: Some("https://hub.example".into()),
                email: Some("u@example.com".into()),
                default_root: Some("/other/default".into()),
            })
        })
        .unwrap();
        assert_eq!(signed_in_disk.total, parent_disk.total);
    }

    #[test]
    fn execute_logout_clears_paths_and_refreshes_coordinator_info() {
        let (coord, probe) = AgentCoordinator::for_test();
        coord.update_paths(
            Some(PathBuf::from("/tmp/agent.sock")),
            Some("/home/u/QSpace".into()),
        );

        // On half-way failure, request a fresh info without tearing down cached paths.
        let err = execute_logout_with(&coord, || {
            Err(AgentError::new("internal", "partial logout failure"))
        })
        .unwrap_err();
        assert_eq!(err.code, "internal");
        assert_eq!(coord.socket(), Some(PathBuf::from("/tmp/agent.sock")));
        assert_eq!(coord.root().as_deref(), Some("/home/u/QSpace"));
        assert_eq!(probe.drain_refresh_flags(), vec![false]);

        let val = execute_logout_with(&coord, || {
            Ok(cli::LogoutResult {
                signed_in: false,
                hub_notified: true,
            })
        })
        .unwrap();
        assert_eq!(val["signed_in"], false);
        assert_eq!(val["hub_notified"], true);
        assert_eq!(coord.socket(), None);
        assert_eq!(coord.root(), None);
        assert_eq!(probe.drain_logged_out_count(), 1);
    }

    #[test]
    fn resolve_socket_and_sync_root_reject_stale_info_when_logout_races_in_between() {
        let signed_in_info = || AgentInfo {
            version: "0.6.0".into(),
            configured: true,
            signed_in: true,
            autostart: false,
            running: true,
            socket: Some("/tmp/stale.sock".into()),
            root: Some("/home/u/StaleRoot".into()),
            node_id: Some("n1".into()),
            name: Some("PC".into()),
            hub_url: Some("https://hub.example".into()),
            email: Some("u@example.com".into()),
            default_root: Some("/home/u/QSpace".into()),
        };

        let (coord, _probe) = AgentCoordinator::for_test();
        let sock_err = resolve_socket_with(&coord, || {
            // Logout completes between `paths_gen` capture and writing the resolved paths.
            coord.on_logged_out();
            Ok(signed_in_info())
        })
        .unwrap_err();
        assert_eq!(sock_err.code, "not_configured");
        assert_eq!(coord.socket(), None);
        assert_eq!(coord.root(), None);

        let root_err = resolve_sync_root_with(&coord, || {
            coord.on_logged_out();
            Ok(signed_in_info())
        })
        .unwrap_err();
        assert_eq!(root_err.code, "not_configured");
        assert_eq!(coord.socket(), None);
        assert_eq!(coord.root(), None);
    }
}
