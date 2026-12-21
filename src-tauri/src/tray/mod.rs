pub mod model;

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, mpsc};
use std::thread;
use std::time::{Duration, Instant};

use serde_json::{Value, json};
use tauri::image::Image;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter, Wry};
use tauri_plugin_opener::OpenerExt;

use crate::agent::AgentError;
use crate::agent::cli::{self, AgentInfo, ServiceAction};
use crate::agent::client::{self, WatchConfig, WatchEvent, WatchHandle};
use model::{
    AgentStatus, PauseItem, RefreshToken, StatusRefreshCoordinator, THROTTLE_INTERVAL, TrayIcon,
    TrayState, TrayThrottler, TrayView, WatchGate,
};

pub const AGENT_EVENT_NAME: &str = "qspace://agent";

const TRAY_ID: &str = "qspace-tray";
const ID_STATUS: &str = "tray_status";
const ID_OPEN_APP: &str = "tray_open_app";
const ID_OPEN_FOLDER: &str = "tray_open_folder";
const ID_PAUSE: &str = "tray_pause";
const ID_RESUME: &str = "tray_resume";
const ID_START_SERVICE: &str = "tray_start_service";
const ID_PAUSE_DISABLED: &str = "tray_pause_disabled";
const ID_QUIT: &str = "tray_quit";

const INFO_POLL_INTERVAL: Duration = Duration::from_secs(5);

const ICON_OK_BYTES: &[u8] = include_bytes!("../../icons/tray/ok.png");
const ICON_SYNC_BYTES: &[u8] = include_bytes!("../../icons/tray/sync.png");
const ICON_PAUSED_BYTES: &[u8] = include_bytes!("../../icons/tray/paused.png");
const ICON_ERROR_BYTES: &[u8] = include_bytes!("../../icons/tray/error.png");

pub fn watch_event_payload(event: &WatchEvent) -> Value {
    match event {
        WatchEvent::Connected(status) => json!({ "type": "connected", "status": status }),
        WatchEvent::Disconnected => json!({ "type": "disconnected" }),
        WatchEvent::Event(ev) => json!({ "type": "event", "event": ev }),
    }
}

fn icon_bytes(icon: TrayIcon) -> &'static [u8] {
    match icon {
        TrayIcon::Ok => ICON_OK_BYTES,
        TrayIcon::Sync => ICON_SYNC_BYTES,
        TrayIcon::Paused => ICON_PAUSED_BYTES,
        TrayIcon::Error => ICON_ERROR_BYTES,
    }
}

fn load_icon(icon: TrayIcon) -> tauri::Result<Image<'static>> {
    Image::from_bytes(icon_bytes(icon)).map(|img| img.to_owned())
}

fn pause_item_spec(pause: PauseItem) -> (&'static str, &'static str, bool) {
    match pause {
        PauseItem::Pause => (ID_PAUSE, "Пауза", true),
        PauseItem::Resume => (ID_RESUME, "Продолжить", true),
        PauseItem::StartService => (ID_START_SERVICE, "Запустить службу", true),
        PauseItem::Disabled => (ID_PAUSE_DISABLED, "Пауза", false),
    }
}

fn build_menu(app: &AppHandle<Wry>, view: &TrayView) -> tauri::Result<Menu<Wry>> {
    let status_item = MenuItem::with_id(app, ID_STATUS, &view.line, false, None::<&str>)?;
    let sep_top = PredefinedMenuItem::separator(app)?;
    let open_app = MenuItem::with_id(app, ID_OPEN_APP, "Открыть Q Space", true, None::<&str>)?;
    let open_folder = MenuItem::with_id(
        app,
        ID_OPEN_FOLDER,
        "Открыть папку",
        view.open_folder,
        None::<&str>,
    )?;
    let (pause_id, pause_label, pause_enabled) = pause_item_spec(view.pause);
    let pause_item = MenuItem::with_id(app, pause_id, pause_label, pause_enabled, None::<&str>)?;
    let sep_bottom = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, ID_QUIT, "Выйти", true, None::<&str>)?;

    Menu::with_items(
        app,
        &[
            &status_item,
            &sep_top,
            &open_app,
            &open_folder,
            &pause_item,
            &sep_bottom,
            &quit_item,
        ],
    )
}

#[derive(Default)]
struct SharedPaths {
    root: Option<String>,
    socket: Option<PathBuf>,
}

/// Handle to the single background coordinator thread that owns the `qspace-agent`
/// watcher, updates the tray (when present), and emits `qspace://agent` to `main`.
#[derive(Clone)]
pub struct AgentCoordinator {
    coord_tx: mpsc::Sender<CoordMsg>,
    shared: Arc<Mutex<SharedPaths>>,
}

impl AgentCoordinator {
    pub fn socket(&self) -> Option<PathBuf> {
        self.shared.lock().ok().and_then(|s| s.socket.clone())
    }

    pub fn root(&self) -> Option<String> {
        self.shared.lock().ok().and_then(|s| s.root.clone())
    }

    pub fn update_paths(&self, socket: Option<PathBuf>, root: Option<String>) {
        if let Ok(mut guard) = self.shared.lock() {
            guard.socket = socket;
            guard.root = root;
        }
    }

    /// Triggers an immediate `cli::info()` re-read in the coordinator, even while
    /// connected, so the watcher switches to a new socket right away.
    pub fn refresh_info(&self, restart_watcher: bool) {
        let _ = self
            .coord_tx
            .send(CoordMsg::RefreshInfo { restart_watcher });
    }
}

pub struct TraySetup {
    pub coordinator: AgentCoordinator,
    pub tray_available: bool,
}

enum WorkerAction {
    OpenFolder(String),
    Pause(PathBuf),
    Resume(PathBuf),
    StartService,
}

enum CoordMsg {
    Watch {
        watch_id: u64,
        event: WatchEvent,
    },
    StatusReply {
        token: RefreshToken,
        result: Result<Value, ()>,
    },
    FreshStatus(Value),
    RpcOk,
    RpcError(String),
    StartServiceClicked,
    StartServiceOk,
    StartServiceError(String),
    RefreshInfo {
        restart_watcher: bool,
    },
    #[cfg(test)]
    Shutdown,
}

struct BusyGuard(Arc<AtomicBool>);

impl Drop for BusyGuard {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}

#[derive(Debug, PartialEq)]
pub enum SafeResumeOutcome {
    Resumed(Value),
    BlockedByGuard { status: Value, reason: String },
    Error(AgentError),
}

/// Checks a fresh `status` before sending `resume` so neither a stale click on
/// «Продолжить» nor a page `desktop_request("resume")` can silently accept a
/// mass-deletion guard stop without inspection.
pub fn safe_resume_with_payload(sock: &Path, resume_payload: &Value) -> SafeResumeOutcome {
    let status = match client::request(sock, &json!({ "cmd": "status" })) {
        Ok(val) => val,
        Err(err) => return SafeResumeOutcome::Error(err),
    };

    if !model::is_safe_to_resume(&status) {
        let parsed = AgentStatus::from_status_json(&status);
        let reason = parsed
            .reason
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("sync paused by protection guard")
            .to_string();
        return SafeResumeOutcome::BlockedByGuard { status, reason };
    }

    match client::request(sock, resume_payload) {
        Ok(reply) => SafeResumeOutcome::Resumed(reply),
        Err(err) => SafeResumeOutcome::Error(err),
    }
}

fn try_build_tray(
    app: &AppHandle<Wry>,
    initial_view: &TrayView,
    shared: &Arc<Mutex<SharedPaths>>,
    coord_tx: &mpsc::Sender<CoordMsg>,
) -> tauri::Result<()> {
    let menu = build_menu(app, initial_view)?;
    let icon = load_icon(initial_view.icon)?;

    let action_busy = Arc::new(AtomicBool::new(false));
    let (action_tx, action_rx) = mpsc::channel::<WorkerAction>();

    let app_for_worker = app.clone();
    let busy_for_worker = Arc::clone(&action_busy);
    let coord_tx_for_worker = coord_tx.clone();
    thread::Builder::new()
        .name("qspace-tray-action-worker".into())
        .spawn(move || {
            for action in action_rx {
                let _guard = BusyGuard(Arc::clone(&busy_for_worker));
                match action {
                    WorkerAction::OpenFolder(path) => {
                        if let Err(err) = app_for_worker.opener().open_path(path, None::<&str>) {
                            eprintln!("qspace-desktop: failed to open folder: {err}");
                        }
                    }
                    WorkerAction::Pause(sock) => {
                        match client::request(&sock, &json!({ "cmd": "pause" })) {
                            Ok(_) => {
                                let _ = coord_tx_for_worker.send(CoordMsg::RpcOk);
                            }
                            Err(err) => {
                                let _ = coord_tx_for_worker.send(CoordMsg::RpcError(err.message));
                            }
                        }
                    }
                    WorkerAction::Resume(sock) => {
                        match safe_resume_with_payload(&sock, &json!({ "cmd": "resume" })) {
                            SafeResumeOutcome::Resumed(_) => {
                                let _ = coord_tx_for_worker.send(CoordMsg::RpcOk);
                            }
                            SafeResumeOutcome::BlockedByGuard { status, .. } => {
                                let _ = coord_tx_for_worker.send(CoordMsg::FreshStatus(status));
                            }
                            SafeResumeOutcome::Error(err) => {
                                let _ = coord_tx_for_worker.send(CoordMsg::RpcError(err.message));
                            }
                        }
                    }
                    WorkerAction::StartService => match cli::service(ServiceAction::Start) {
                        Ok(_) => {
                            let _ = coord_tx_for_worker.send(CoordMsg::StartServiceOk);
                        }
                        Err(err) => {
                            let _ =
                                coord_tx_for_worker.send(CoordMsg::StartServiceError(err.message));
                        }
                    },
                }
            }
        })
        .map_err(tauri::Error::Io)?;

    let shared_for_menu = Arc::clone(shared);
    let busy_for_menu = Arc::clone(&action_busy);
    let coord_tx_for_menu = coord_tx.clone();
    // If `build(app)` fails, `action_tx` is dropped and the action worker exits cleanly.
    TrayIconBuilder::with_id(TRAY_ID)
        .icon(icon)
        .menu(&menu)
        .show_menu_on_left_click(true)
        .on_menu_event(move |app, event| {
            handle_menu_event(
                app,
                event.id().as_ref(),
                &shared_for_menu,
                &busy_for_menu,
                &action_tx,
                &coord_tx_for_menu,
            );
        })
        .build(app)?;

    Ok(())
}

/// Starts the single background coordinator + status worker (which always run so
/// `qspace://agent` events work even without a tray host) and attempts to create
/// the system tray icon. Reports whether the tray icon was created.
pub fn setup(app: &AppHandle<Wry>) -> tauri::Result<TraySetup> {
    let initial_state = TrayState::default();
    let initial_view = model::derive(&initial_state.as_input(Instant::now()));

    let shared = Arc::new(Mutex::new(SharedPaths::default()));
    let (coord_tx, coord_rx) = mpsc::channel::<CoordMsg>();
    let (refresh_tx, refresh_rx) = mpsc::channel::<(PathBuf, RefreshToken)>();

    let tray_available = match try_build_tray(app, &initial_view, &shared, &coord_tx) {
        Ok(()) => true,
        Err(err) => {
            eprintln!("qspace-desktop: tray unavailable: {err}");
            false
        }
    };

    let coord_tx_for_refresh = coord_tx.clone();
    thread::Builder::new()
        .name("qspace-tray-status-worker".into())
        .spawn(move || {
            for (sock, token) in refresh_rx {
                let result = client::request(&sock, &json!({ "cmd": "status" })).map_err(|_| ());
                let _ = coord_tx_for_refresh.send(CoordMsg::StatusReply { token, result });
            }
        })
        .map_err(tauri::Error::Io)?;

    let app_for_emit = app.clone();
    let app_for_tray = app.clone();
    let shared_for_coord = Arc::clone(&shared);
    let coord_tx_for_coord = coord_tx.clone();
    thread::Builder::new()
        .name("qspace-tray-coordinator".into())
        .spawn(move || {
            run_coordinator_loop(
                initial_state,
                initial_view,
                shared_for_coord,
                coord_tx_for_coord,
                coord_rx,
                refresh_tx,
                WatchConfig::default(),
                INFO_POLL_INTERVAL,
                cli::info,
                move |payload| {
                    let _ = app_for_emit.emit_to(
                        crate::window::MAIN_WINDOW_LABEL,
                        AGENT_EVENT_NAME,
                        payload,
                    );
                },
                move |view, prev_icon| {
                    if tray_available {
                        apply_view_on_main_thread(&app_for_tray, view, prev_icon);
                    }
                },
            );
        })
        .map_err(tauri::Error::Io)?;

    Ok(TraySetup {
        coordinator: AgentCoordinator { coord_tx, shared },
        tray_available,
    })
}

fn enqueue_worker_action(
    busy: &Arc<AtomicBool>,
    action_tx: &mpsc::Sender<WorkerAction>,
    action: WorkerAction,
) -> bool {
    if busy
        .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
        .is_err()
    {
        return false;
    }
    if action_tx.send(action).is_err() {
        busy.store(false, Ordering::Release);
        return false;
    }
    true
}

fn handle_menu_event(
    app: &AppHandle<Wry>,
    id: &str,
    shared: &Arc<Mutex<SharedPaths>>,
    busy: &Arc<AtomicBool>,
    action_tx: &mpsc::Sender<WorkerAction>,
    coord_tx: &mpsc::Sender<CoordMsg>,
) {
    match id {
        ID_OPEN_APP => {
            crate::open_main_window(app);
        }
        ID_OPEN_FOLDER => {
            let root = shared.lock().ok().and_then(|s| s.root.clone());
            if let Some(path) = root {
                let _ = enqueue_worker_action(busy, action_tx, WorkerAction::OpenFolder(path));
            }
        }
        ID_PAUSE => {
            let socket = shared.lock().ok().and_then(|s| s.socket.clone());
            if let Some(sock) = socket {
                let _ = enqueue_worker_action(busy, action_tx, WorkerAction::Pause(sock));
            }
        }
        ID_RESUME => {
            let socket = shared.lock().ok().and_then(|s| s.socket.clone());
            if let Some(sock) = socket {
                let _ = enqueue_worker_action(busy, action_tx, WorkerAction::Resume(sock));
            }
        }
        ID_START_SERVICE => {
            if enqueue_worker_action(busy, action_tx, WorkerAction::StartService) {
                let _ = coord_tx.send(CoordMsg::StartServiceClicked);
            }
        }
        ID_QUIT => {
            app.exit(0);
        }
        _ => {}
    }
}

fn dispatch_refresh(
    refresh_tx: &mpsc::Sender<(PathBuf, RefreshToken)>,
    socket: &Option<PathBuf>,
    token: Option<RefreshToken>,
) {
    if let (Some(sock), Some(token)) = (socket.as_ref(), token) {
        let _ = refresh_tx.send((sock.clone(), token));
    }
}

fn apply_view_on_main_thread(app: &AppHandle<Wry>, view: TrayView, prev_icon: Option<TrayIcon>) {
    let app_handle = app.clone();
    let app_for_closure = app.clone();
    let _ = app_handle.run_on_main_thread(move || {
        let Some(tray) = app_for_closure.tray_by_id(TRAY_ID) else {
            return;
        };
        if prev_icon != Some(view.icon)
            && let Ok(icon) = load_icon(view.icon)
        {
            let _ = tray.set_icon(Some(icon));
        }
        if let Ok(menu) = build_menu(&app_for_closure, &view) {
            let _ = tray.set_menu(Some(menu));
        }
    });
}

#[allow(clippy::too_many_arguments)]
fn run_coordinator_loop<FInfo, FEmit, FApply>(
    mut state: TrayState,
    initial_view: TrayView,
    shared: Arc<Mutex<SharedPaths>>,
    tx: mpsc::Sender<CoordMsg>,
    rx: mpsc::Receiver<CoordMsg>,
    refresh_tx: mpsc::Sender<(PathBuf, RefreshToken)>,
    watch_config: WatchConfig,
    info_poll_interval: Duration,
    mut info_fn: FInfo,
    mut emit_event: FEmit,
    mut apply_tray: FApply,
) where
    FInfo: FnMut() -> Result<AgentInfo, AgentError>,
    FEmit: FnMut(Value),
    FApply: FnMut(TrayView, Option<TrayIcon>),
{
    let start = Instant::now();
    let mut throttler = TrayThrottler::new(THROTTLE_INTERVAL);
    let _ = throttler.push(initial_view.clone(), start);
    let mut last_applied_icon = Some(initial_view.icon);
    let mut refresh = StatusRefreshCoordinator::new();
    let mut watch_gate = WatchGate::new();

    let mut socket: Option<PathBuf> = None;
    let mut watch_handle: Option<WatchHandle> = None;
    let mut next_info_poll: Option<Instant> = Some(start);
    let mut force_info_poll = false;
    let mut pending_forced_refresh = false;
    let mut pending_forced_restart = false;
    let mut restart_watch_on_same_socket = false;

    loop {
        let now = Instant::now();

        let poll_due = force_info_poll
            || ((!state.service_running || pending_forced_refresh)
                && next_info_poll.is_some_and(|due| now >= due));
        if poll_due {
            force_info_poll = false;
            let force_restart = restart_watch_on_same_socket || pending_forced_restart;

            match info_fn() {
                Ok(info) if !info.configured => {
                    pending_forced_refresh = false;
                    pending_forced_restart = false;
                    restart_watch_on_same_socket = false;
                    let was_running = state.service_running;
                    watch_gate.drop_watcher();
                    watch_handle = None;
                    socket = None;
                    state.on_unconfigured();
                    refresh.on_watcher_reset();
                    if let Ok(mut guard) = shared.lock() {
                        guard.socket = None;
                        guard.root = None;
                    }
                    if was_running {
                        emit_event(watch_event_payload(&WatchEvent::Disconnected));
                    }
                    next_info_poll = Some(Instant::now() + info_poll_interval);
                }
                Ok(info) => {
                    pending_forced_refresh = false;
                    pending_forced_restart = false;
                    restart_watch_on_same_socket = false;
                    state.configured = true;
                    state.root = info.root.filter(|r| !r.is_empty());
                    let new_sock = info.socket.filter(|s| !s.is_empty()).map(PathBuf::from);
                    let socket_changed = new_sock != socket;
                    if socket_changed || watch_handle.is_none() || force_restart {
                        let was_running = state.service_running;
                        watch_gate.drop_watcher();
                        watch_handle = None;
                        refresh.on_watcher_reset();
                        if was_running {
                            state.on_disconnected();
                            emit_event(watch_event_payload(&WatchEvent::Disconnected));
                        }
                        socket = new_sock.clone();
                        if let Ok(mut guard) = shared.lock() {
                            guard.socket = new_sock.clone();
                        }
                        if let Some(sock_path) = new_sock {
                            let watch_id = watch_gate.start_watcher();
                            let tx_watch = tx.clone();
                            watch_handle = Some(client::watch_with_config(
                                sock_path,
                                watch_config.clone(),
                                move |event| {
                                    let _ = tx_watch.send(CoordMsg::Watch { watch_id, event });
                                },
                            ));
                        }
                    }
                    next_info_poll = if state.service_running {
                        None
                    } else {
                        Some(Instant::now() + info_poll_interval)
                    };
                }
                Err(_) => {
                    if !state.configured {
                        watch_gate.drop_watcher();
                        watch_handle = None;
                        refresh.on_watcher_reset();
                        socket = None;
                    }
                    // Keep any working connection intact and retry after the normal
                    // poll interval if disconnected or a forced refresh is pending.
                    next_info_poll = if !state.service_running || pending_forced_refresh {
                        Some(Instant::now() + info_poll_interval)
                    } else {
                        None
                    };
                }
            }
        }

        let now = Instant::now();
        state.expire_rpc_error(now);

        let view = model::derive(&state.as_input(now));
        if let Ok(mut guard) = shared.lock() {
            guard.root = state.effective_root().map(ToOwned::to_owned);
        }
        if let Some(emitted) = throttler.push(view, now) {
            let prev_icon = last_applied_icon;
            last_applied_icon = Some(emitted.icon);
            apply_tray(emitted, prev_icon);
        }

        let deadline = [
            throttler.next_flush_at(),
            state.next_running_cycle_deadline(now),
            state.next_rpc_error_deadline(now),
            next_info_poll,
        ]
        .into_iter()
        .flatten()
        .min();

        // Coordinator holds `tx` for spawning watchers, so `rx` closes only on process exit.
        let msg = match deadline {
            Some(at) => {
                let wait = at.saturating_duration_since(Instant::now());
                match rx.recv_timeout(wait) {
                    Ok(msg) => Some(msg),
                    Err(mpsc::RecvTimeoutError::Timeout) => None,
                    Err(mpsc::RecvTimeoutError::Disconnected) => break,
                }
            }
            None => match rx.recv() {
                Ok(msg) => Some(msg),
                Err(_) => break,
            },
        };

        let Some(msg) = msg else {
            continue;
        };

        let now = Instant::now();
        match msg {
            CoordMsg::Watch { watch_id, event } => {
                if !watch_gate.is_current(watch_id) {
                    continue;
                }
                emit_event(watch_event_payload(&event));
                match event {
                    WatchEvent::Connected(snapshot) => {
                        state.service_running = true;
                        state.start_service_error = None;
                        state.apply_snapshot(&snapshot, now);
                        refresh.on_connected(now);
                        if !pending_forced_refresh {
                            next_info_poll = None;
                        }
                    }
                    WatchEvent::Event(val) => {
                        let kind = state.apply_event(&val, now);
                        let next_token = refresh.on_event(kind, now);
                        dispatch_refresh(&refresh_tx, &socket, next_token);
                    }
                    WatchEvent::Disconnected => {
                        state.on_disconnected();
                        refresh.on_disconnected();
                        next_info_poll = Some(Instant::now() + info_poll_interval);
                    }
                }
            }
            CoordMsg::StatusReply { token, result } => match result {
                Ok(val) => {
                    let dec = refresh.finish_ok(token, now);
                    if dec.accept && state.service_running {
                        state.apply_snapshot(&val, now);
                    }
                    dispatch_refresh(&refresh_tx, &socket, dec.next);
                }
                Err(()) => {
                    refresh.finish_err(token);
                }
            },
            CoordMsg::FreshStatus(val) => {
                if state.service_running {
                    state.apply_snapshot(&val, now);
                    refresh.on_fresh_status(now);
                }
            }
            CoordMsg::RpcOk => {
                state.rpc_error = None;
                if state.service_running {
                    let next_token = refresh.request_refresh(now);
                    dispatch_refresh(&refresh_tx, &socket, next_token);
                }
            }
            CoordMsg::RpcError(err) => {
                if state.service_running {
                    state.set_rpc_error(err, now);
                }
            }
            CoordMsg::StartServiceClicked => {
                state.start_service_error = None;
            }
            CoordMsg::StartServiceOk => {
                state.start_service_error = None;
                if !state.service_running {
                    force_info_poll = true;
                    restart_watch_on_same_socket = true;
                }
            }
            CoordMsg::StartServiceError(err) => {
                if !state.service_running {
                    state.start_service_error = Some(err);
                }
            }
            CoordMsg::RefreshInfo { restart_watcher } => {
                force_info_poll = true;
                pending_forced_refresh = true;
                if restart_watcher {
                    pending_forced_restart = true;
                }
                if restart_watcher || !state.service_running {
                    restart_watch_on_same_socket = true;
                }
            }
            #[cfg(test)]
            CoordMsg::Shutdown => break,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn embedded_tray_icons_decode_as_64x64_png() {
        for icon in [
            TrayIcon::Ok,
            TrayIcon::Sync,
            TrayIcon::Paused,
            TrayIcon::Error,
        ] {
            let img = load_icon(icon).expect("icon PNG must decode");
            assert_eq!(img.width(), 64, "icon {icon:?} width");
            assert_eq!(img.height(), 64, "icon {icon:?} height");
        }
    }

    #[test]
    fn pause_item_spec_has_distinct_ids_and_brief_labels() {
        let specs = [
            pause_item_spec(PauseItem::Pause),
            pause_item_spec(PauseItem::Resume),
            pause_item_spec(PauseItem::StartService),
            pause_item_spec(PauseItem::Disabled),
        ];
        assert_eq!(specs[0], (ID_PAUSE, "Пауза", true));
        assert_eq!(specs[1], (ID_RESUME, "Продолжить", true));
        assert_eq!(specs[2], (ID_START_SERVICE, "Запустить службу", true));
        assert_eq!(specs[3], (ID_PAUSE_DISABLED, "Пауза", false));

        // All 4 menu IDs must be strictly distinct.
        let ids: std::collections::HashSet<&str> = specs.iter().map(|s| s.0).collect();
        assert_eq!(ids.len(), 4);
    }

    #[cfg(unix)]
    #[test]
    fn safe_resume_blocks_guard_stop_and_allows_user_pause() {
        use std::io::{BufRead, BufReader, Write};
        use std::os::unix::net::UnixListener;
        use tempfile::tempdir;

        let dir = tempdir().unwrap();

        // Case 1: guard stop -> must NOT send `resume`.
        let sock_guard = dir.path().join("guard.sock");
        let listener = UnixListener::bind(&sock_guard).unwrap();
        let srv = thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut line = String::new();
            BufReader::new(stream.try_clone().unwrap())
                .read_line(&mut line)
                .unwrap();
            let req: Value = serde_json::from_str(&line).unwrap();
            assert_eq!(req["cmd"], "status");
            writeln!(
                stream,
                r#"{{"ok":true,"paused":true,"reason":"mass deletion guard: 50 files"}}"#
            )
            .unwrap();
            // No second connection (resume) should be made.
            listener.set_nonblocking(true).unwrap();
            thread::sleep(Duration::from_millis(50));
            assert!(listener.accept().is_err());
        });

        let outcome = safe_resume_with_payload(&sock_guard, &json!({ "cmd": "resume" }));
        match outcome {
            SafeResumeOutcome::BlockedByGuard { status, reason } => {
                assert_eq!(status["reason"], "mass deletion guard: 50 files");
                assert_eq!(reason, "mass deletion guard: 50 files");
            }
            other => panic!("expected BlockedByGuard, got {other:?}"),
        }
        srv.join().unwrap();

        // Case 2: paused by user -> sends `status` then `resume`.
        let sock_user = dir.path().join("user.sock");
        let listener = UnixListener::bind(&sock_user).unwrap();
        let srv = thread::spawn(move || {
            let (mut s1, _) = listener.accept().unwrap();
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

            let (mut s2, _) = listener.accept().unwrap();
            line.clear();
            BufReader::new(s2.try_clone().unwrap())
                .read_line(&mut line)
                .unwrap();
            assert_eq!(
                serde_json::from_str::<Value>(&line).unwrap()["cmd"],
                "resume"
            );
            writeln!(s2, r#"{{"ok":true}}"#).unwrap();
        });

        assert_eq!(
            safe_resume_with_payload(&sock_user, &json!({ "cmd": "resume" })),
            SafeResumeOutcome::Resumed(json!({ "ok": true }))
        );
        srv.join().unwrap();
    }

    #[test]
    fn watch_event_payload_matches_protocol_contract() {
        assert_eq!(
            watch_event_payload(&WatchEvent::Connected(json!({"paused": false}))),
            json!({"type": "connected", "status": {"paused": false}})
        );
        assert_eq!(
            watch_event_payload(&WatchEvent::Disconnected),
            json!({"type": "disconnected"})
        );
        assert_eq!(
            watch_event_payload(&WatchEvent::Event(json!({"event": "cycle_started"}))),
            json!({"type": "event", "event": {"event": "cycle_started"}})
        );
    }

    #[cfg(unix)]
    #[test]
    fn coordinator_emits_events_and_switches_socket_on_refresh_while_connected() {
        use std::io::{BufRead, BufReader, Write};
        use std::os::unix::net::UnixListener;
        use tempfile::tempdir;

        let dir = tempdir().unwrap();
        let sock1 = dir.path().join("s1.sock");
        let sock2 = dir.path().join("s2.sock");
        let l1 = UnixListener::bind(&sock1).unwrap();
        let l2 = UnixListener::bind(&sock2).unwrap();

        let (s1_stop_tx, s1_stop_rx) = mpsc::channel::<()>();
        let srv1 = thread::spawn(move || {
            let (mut stream, _) = l1.accept().unwrap();
            let mut line = String::new();
            BufReader::new(stream.try_clone().unwrap())
                .read_line(&mut line)
                .unwrap();
            writeln!(stream, r#"{{"ok":true,"subscribed":true,"protocol":1}}"#).unwrap();
            writeln!(
                stream,
                r#"{{"event":"status","status":{{"node":"first","root":"/r1"}}}}"#
            )
            .unwrap();
            writeln!(stream, r#"{{"event":"cycle_started"}}"#).unwrap();
            let _ = s1_stop_rx.recv_timeout(Duration::from_secs(3));
        });

        let (s2_stop_tx, s2_stop_rx) = mpsc::channel::<()>();
        let srv2 = thread::spawn(move || {
            let (mut stream, _) = l2.accept().unwrap();
            let mut line = String::new();
            BufReader::new(stream.try_clone().unwrap())
                .read_line(&mut line)
                .unwrap();
            writeln!(stream, r#"{{"ok":true,"subscribed":true,"protocol":1}}"#).unwrap();
            writeln!(
                stream,
                r#"{{"event":"status","status":{{"node":"second","root":"/r2"}}}}"#
            )
            .unwrap();
            let _ = s2_stop_rx.recv_timeout(Duration::from_secs(3));
        });

        let current_socket = Arc::new(Mutex::new(sock1.clone()));
        let info_socket = Arc::clone(&current_socket);

        let (emitted_tx, emitted_rx) = mpsc::channel::<Value>();
        let shared = Arc::new(Mutex::new(SharedPaths::default()));
        let (coord_tx, coord_rx) = mpsc::channel::<CoordMsg>();
        let (refresh_tx, _refresh_rx) = mpsc::channel::<(PathBuf, RefreshToken)>();

        let fast_watch = WatchConfig {
            reconnect_delays: vec![Duration::from_millis(20)],
            read_timeout: Duration::from_millis(50),
            snapshot_fallback_timeout: Duration::from_millis(120),
        };

        let initial_state = TrayState::default();
        let initial_view = model::derive(&initial_state.as_input(Instant::now()));
        let coord_tx_bg = coord_tx.clone();
        let shared_bg = Arc::clone(&shared);

        let handle = thread::spawn(move || {
            run_coordinator_loop(
                initial_state,
                initial_view,
                shared_bg,
                coord_tx_bg,
                coord_rx,
                refresh_tx,
                fast_watch,
                Duration::from_millis(40),
                move || {
                    let s = info_socket.lock().unwrap().to_string_lossy().into_owned();
                    Ok(AgentInfo {
                        version: "0.5.0".into(),
                        configured: true,
                        signed_in: true,
                        autostart: false,
                        running: true,
                        socket: Some(s),
                        root: Some("/r".into()),
                        node_id: Some("n".into()),
                        name: Some("PC".into()),
                        hub_url: None,
                        email: None,
                        default_root: None,
                    })
                },
                move |payload| {
                    let _ = emitted_tx.send(payload);
                },
                |_view, _prev| {
                    // Simulates tray unavailable (no-op).
                },
            );
        });

        let ev1 = emitted_rx.recv_timeout(Duration::from_secs(2)).unwrap();
        assert_eq!(
            ev1,
            json!({"type": "connected", "status": {"node": "first", "root": "/r1"}})
        );
        let ev2 = emitted_rx.recv_timeout(Duration::from_secs(2)).unwrap();
        assert_eq!(
            ev2,
            json!({"type": "event", "event": {"event": "cycle_started"}})
        );

        // Switch socket while STILL CONNECTED and notify coordinator.
        *current_socket.lock().unwrap() = sock2.clone();
        coord_tx
            .send(CoordMsg::RefreshInfo {
                restart_watcher: true,
            })
            .unwrap();

        let ev3 = emitted_rx.recv_timeout(Duration::from_secs(2)).unwrap();
        assert_eq!(ev3, json!({"type": "disconnected"}));

        let ev4 = emitted_rx.recv_timeout(Duration::from_secs(2)).unwrap();
        assert_eq!(
            ev4,
            json!({"type": "connected", "status": {"node": "second", "root": "/r2"}})
        );

        // Inject a stale watch event with watch_id=1 -> must be ignored by WatchGate.
        coord_tx
            .send(CoordMsg::Watch {
                watch_id: 1,
                event: WatchEvent::Event(json!({"event": "stale_from_old_watcher"})),
            })
            .unwrap();
        assert!(emitted_rx.recv_timeout(Duration::from_millis(120)).is_err());

        assert_eq!(
            shared.lock().unwrap().socket.as_deref(),
            Some(sock2.as_path())
        );

        let _ = coord_tx.send(CoordMsg::Shutdown);
        let _ = s1_stop_tx.send(());
        let _ = s2_stop_tx.send(());
        handle.join().unwrap();
        srv1.join().unwrap();
        srv2.join().unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn coordinator_retries_failed_forced_refresh_while_connected_without_dropping() {
        use std::io::{BufRead, BufReader, Write};
        use std::os::unix::net::UnixListener;
        use std::sync::atomic::AtomicUsize;
        use tempfile::tempdir;

        let dir = tempdir().unwrap();
        let sock1 = dir.path().join("s1.sock");
        let sock2 = dir.path().join("s2.sock");
        let l1 = UnixListener::bind(&sock1).unwrap();
        let l2 = UnixListener::bind(&sock2).unwrap();

        let (s1_ping_tx, s1_ping_rx) = mpsc::channel::<()>();
        let (s1_stop_tx, s1_stop_rx) = mpsc::channel::<()>();
        let srv1 = thread::spawn(move || {
            let (mut stream, _) = l1.accept().unwrap();
            let mut line = String::new();
            BufReader::new(stream.try_clone().unwrap())
                .read_line(&mut line)
                .unwrap();
            writeln!(stream, r#"{{"ok":true,"subscribed":true,"protocol":1}}"#).unwrap();
            writeln!(
                stream,
                r#"{{"event":"status","status":{{"node":"first","root":"/r1"}}}}"#
            )
            .unwrap();
            if s1_ping_rx.recv_timeout(Duration::from_secs(3)).is_ok() {
                let _ = writeln!(stream, r#"{{"event":"still_alive"}}"#);
            }
            let _ = s1_stop_rx.recv_timeout(Duration::from_secs(3));
        });

        let (s2_stop_tx, s2_stop_rx) = mpsc::channel::<()>();
        let srv2 = thread::spawn(move || {
            let (mut stream, _) = l2.accept().unwrap();
            let mut line = String::new();
            BufReader::new(stream.try_clone().unwrap())
                .read_line(&mut line)
                .unwrap();
            writeln!(stream, r#"{{"ok":true,"subscribed":true,"protocol":1}}"#).unwrap();
            writeln!(
                stream,
                r#"{{"event":"status","status":{{"node":"second","root":"/r2"}}}}"#
            )
            .unwrap();
            let _ = s2_stop_rx.recv_timeout(Duration::from_secs(3));
        });

        // info_fn sequence:
        // call 0 -> sock1 (initial connect)
        // call 1 -> Err (first forced refresh fails transiently)
        // call 2 -> Err (retry 1 fails transiently; connection to sock1 must stay alive!)
        // call 3+ -> sock2 (retry 2 succeeds and switches socket)
        let call_count = Arc::new(AtomicUsize::new(0));
        let call_count_fn = Arc::clone(&call_count);
        let sock1_fn = sock1.clone();
        let sock2_fn = sock2.clone();
        let allow_success = Arc::new(AtomicBool::new(false));
        let allow_success_fn = Arc::clone(&allow_success);

        let (emitted_tx, emitted_rx) = mpsc::channel::<Value>();
        let shared = Arc::new(Mutex::new(SharedPaths::default()));
        let (coord_tx, coord_rx) = mpsc::channel::<CoordMsg>();
        let (refresh_tx, _refresh_rx) = mpsc::channel::<(PathBuf, RefreshToken)>();

        let fast_watch = WatchConfig {
            reconnect_delays: vec![Duration::from_millis(20)],
            read_timeout: Duration::from_millis(50),
            snapshot_fallback_timeout: Duration::from_millis(120),
        };

        let initial_state = TrayState::default();
        let initial_view = model::derive(&initial_state.as_input(Instant::now()));
        let coord_tx_bg = coord_tx.clone();
        let shared_bg = Arc::clone(&shared);

        let handle = thread::spawn(move || {
            run_coordinator_loop(
                initial_state,
                initial_view,
                shared_bg,
                coord_tx_bg,
                coord_rx,
                refresh_tx,
                fast_watch,
                Duration::from_millis(40),
                move || {
                    let n = call_count_fn.fetch_add(1, Ordering::SeqCst);
                    if n == 0 {
                        return Ok(AgentInfo {
                            version: "0.5.0".into(),
                            configured: true,
                            signed_in: true,
                            autostart: false,
                            running: true,
                            socket: Some(sock1_fn.to_string_lossy().into_owned()),
                            root: Some("/r1".into()),
                            node_id: Some("n1".into()),
                            name: Some("PC".into()),
                            hub_url: None,
                            email: None,
                            default_root: None,
                        });
                    }
                    if !allow_success_fn.load(Ordering::Acquire) {
                        return Err(AgentError::new("io_error", "transient info failure"));
                    }
                    Ok(AgentInfo {
                        version: "0.5.0".into(),
                        configured: true,
                        signed_in: true,
                        autostart: false,
                        running: true,
                        socket: Some(sock2_fn.to_string_lossy().into_owned()),
                        root: Some("/r2".into()),
                        node_id: Some("n2".into()),
                        name: Some("PC".into()),
                        hub_url: None,
                        email: None,
                        default_root: None,
                    })
                },
                move |payload| {
                    let _ = emitted_tx.send(payload);
                },
                |_view, _prev| {},
            );
        });

        assert_eq!(
            emitted_rx.recv_timeout(Duration::from_secs(2)).unwrap(),
            json!({"type": "connected", "status": {"node": "first", "root": "/r1"}})
        );

        // Trigger forced refresh while info_fn is failing.
        coord_tx
            .send(CoordMsg::RefreshInfo {
                restart_watcher: true,
            })
            .unwrap();

        // Give it time to fail; working connection must NOT be dropped.
        thread::sleep(Duration::from_millis(90));
        let _ = s1_ping_tx.send(());
        let alive_ev = emitted_rx.recv_timeout(Duration::from_secs(1)).unwrap();
        assert_eq!(
            alive_ev,
            json!({"type": "event", "event": {"event": "still_alive"}})
        );

        // Now let the retried info_fn succeed -> must switch to sock2 automatically.
        allow_success.store(true, Ordering::Release);
        assert_eq!(
            emitted_rx.recv_timeout(Duration::from_secs(1)).unwrap(),
            json!({"type": "disconnected"})
        );
        assert_eq!(
            emitted_rx.recv_timeout(Duration::from_secs(1)).unwrap(),
            json!({"type": "connected", "status": {"node": "second", "root": "/r2"}})
        );

        let _ = coord_tx.send(CoordMsg::Shutdown);
        let _ = s1_stop_tx.send(());
        let _ = s2_stop_tx.send(());
        handle.join().unwrap();
        srv1.join().unwrap();
        srv2.join().unwrap();
    }
}
