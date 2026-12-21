pub mod host;
pub mod model;

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, mpsc};
use std::thread;
use std::time::Instant;

use serde_json::{Value, json};
use tauri::image::Image;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter, Manager, Wry};
use tauri_plugin_opener::OpenerExt;

use crate::agent::AgentError;
use crate::agent::cli::{self, AgentInfo, ServiceAction};
use crate::agent::client::{self, WatchConfig, WatchEvent, WatchHandle};
use crate::commands::{CommandState, QuitDecision};
use host::TrayHostState;
use model::{
    AgentStatus, InfoPollBackoff, PauseItem, RefreshToken, StatusRefreshCoordinator,
    THROTTLE_INTERVAL, TrayIcon, TrayState, TrayThrottler, TrayView, WatchGate,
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

const ICON_OK_BYTES: &[u8] = include_bytes!("../../icons/tray/ok.png");
const ICON_SYNC_BYTES: &[u8] = include_bytes!("../../icons/tray/sync.png");
const ICON_PAUSED_BYTES: &[u8] = include_bytes!("../../icons/tray/paused.png");
const ICON_ERROR_BYTES: &[u8] = include_bytes!("../../icons/tray/error.png");
const ICON_CLEANUP_BYTES: &[u8] = include_bytes!("../../icons/tray/cleanup.png");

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
        TrayIcon::Cleanup => ICON_CLEANUP_BYTES,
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
    paths_gen: u64,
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

    pub fn paths_gen(&self) -> u64 {
        self.shared.lock().map(|s| s.paths_gen).unwrap_or(0)
    }

    pub fn update_paths(&self, socket: Option<PathBuf>, root: Option<String>) {
        if let Ok(mut guard) = self.shared.lock() {
            guard.paths_gen = guard.paths_gen.wrapping_add(1);
            guard.socket = socket;
            guard.root = root.clone();
        }
        let _ = self.coord_tx.send(CoordMsg::UpdatePaths { root });
    }

    /// Writes `socket` and `root` only if `paths_gen` still equals `expected_gen`.
    /// Returns `true` when the write succeeded, `false` when a concurrent update
    /// or logout already advanced `paths_gen`.
    pub fn update_paths_if_gen(
        &self,
        expected_gen: u64,
        socket: Option<PathBuf>,
        root: Option<String>,
    ) -> bool {
        let written = match self.shared.lock() {
            Ok(mut guard) => {
                if guard.paths_gen == expected_gen {
                    guard.paths_gen = guard.paths_gen.wrapping_add(1);
                    guard.socket = socket;
                    guard.root = root.clone();
                    true
                } else {
                    false
                }
            }
            Err(_) => false,
        };
        if written {
            let _ = self.coord_tx.send(CoordMsg::UpdatePaths { root });
        }
        written
    }

    /// Triggers an immediate `cli::info()` re-read in the coordinator, even while
    /// connected, so the watcher switches to a new socket right away.
    pub fn refresh_info(&self, restart_watcher: bool) {
        let _ = self
            .coord_tx
            .send(CoordMsg::RefreshInfo { restart_watcher });
    }

    /// Immediately clears cached paths, advances `paths_gen` under the shared lock
    /// to fence any in-flight `info` poll, and tells the coordinator to drop its
    /// watcher and switch to «Компьютер не подключён».
    pub fn on_logged_out(&self) {
        let paths_gen = match self.shared.lock() {
            Ok(mut guard) => {
                guard.paths_gen = guard.paths_gen.wrapping_add(1);
                guard.socket = None;
                guard.root = None;
                guard.paths_gen
            }
            Err(_) => 0,
        };
        let _ = self.coord_tx.send(CoordMsg::LoggedOut { paths_gen });
    }

    /// Resets the periodic `info` poll backoff when the window or tray menu asks
    /// for something so recovery feels responsive without busy-polling while idle.
    pub fn note_activity(&self) {
        let _ = self.coord_tx.send(CoordMsg::Activity);
    }

    /// Switches the tray line immediately to «Завершаю подключение…» when quit was
    /// requested while `qspace-agent setup` is still running.
    pub fn set_finishing_setup(&self) {
        let _ = self.coord_tx.send(CoordMsg::FinishingSetup);
    }

    #[cfg(test)]
    pub(crate) fn for_test() -> (Self, CoordTestProbe) {
        let (coord_tx, coord_rx) = mpsc::channel();
        let shared = Arc::new(Mutex::new(SharedPaths::default()));
        (Self { coord_tx, shared }, CoordTestProbe { rx: coord_rx })
    }
}

#[cfg(test)]
pub(crate) struct CoordTestProbe {
    rx: mpsc::Receiver<CoordMsg>,
}

#[cfg(test)]
impl CoordTestProbe {
    pub(crate) fn drain_refresh_flags(&self) -> Vec<bool> {
        let mut out = Vec::new();
        while let Ok(msg) = self.rx.try_recv() {
            if let CoordMsg::RefreshInfo { restart_watcher } = msg {
                out.push(restart_watcher);
            }
        }
        out
    }

    pub(crate) fn drain_logged_out_count(&self) -> usize {
        let mut count = 0;
        while let Ok(msg) = self.rx.try_recv() {
            if matches!(msg, CoordMsg::LoggedOut { .. }) {
                count += 1;
            }
        }
        count
    }
}

pub struct TraySetup {
    pub coordinator: AgentCoordinator,
    pub host_state: TrayHostState,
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
    UpdatePaths {
        root: Option<String>,
    },
    RefreshInfo {
        restart_watcher: bool,
    },
    LoggedOut {
        paths_gen: u64,
    },
    Activity,
    FinishingSetup,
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

    let parsed = AgentStatus::from_status_json(&status);
    if !parsed.paused {
        return SafeResumeOutcome::Resumed(json!({ "ok": true, "was_paused": false }));
    }

    if !model::is_safe_to_resume(&status) {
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
    command_state: CommandState,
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
                &command_state,
            );
        })
        .build(app)?;

    Ok(())
}

/// Starts the single background coordinator + status worker (which always run so
/// `qspace://agent` events work even without a tray host) and attempts to create
/// the system tray icon. Reports both icon build status and live StatusNotifier
/// host availability through `TrayHostState`.
pub fn setup(app: &AppHandle<Wry>, command_state: CommandState) -> tauri::Result<TraySetup> {
    let initial_state = TrayState::default();
    let initial_view = model::derive(&initial_state.as_input(Instant::now()));

    let shared = Arc::new(Mutex::new(SharedPaths::default()));
    let (coord_tx, coord_rx) = mpsc::channel::<CoordMsg>();
    let (refresh_tx, refresh_rx) = mpsc::channel::<(PathBuf, RefreshToken)>();

    let icon_built = match try_build_tray(app, &initial_view, &shared, &coord_tx, command_state) {
        Ok(()) => true,
        Err(err) => {
            eprintln!("qspace-desktop: tray unavailable: {err}");
            false
        }
    };
    let host_state = TrayHostState::new_for_session(icon_built);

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
                InfoPollBackoff::default_schedule(),
                cli::info,
                move |payload| {
                    let _ = app_for_emit.emit_to(
                        crate::window::MAIN_WINDOW_LABEL,
                        AGENT_EVENT_NAME,
                        payload,
                    );
                },
                move |view, prev_icon| {
                    if icon_built {
                        apply_view_on_main_thread(&app_for_tray, view, prev_icon);
                    }
                },
            );
        })
        .map_err(tauri::Error::Io)?;

    Ok(TraySetup {
        coordinator: AgentCoordinator { coord_tx, shared },
        host_state,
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

fn handle_quit_request(
    app: &AppHandle<Wry>,
    command_state: &CommandState,
    coord_tx: &mpsc::Sender<CoordMsg>,
) {
    match command_state.request_quit() {
        QuitDecision::WaitForSetup => {
            let _ = coord_tx.send(CoordMsg::FinishingSetup);
            if let Some(win) = app.get_webview_window(crate::window::MAIN_WINDOW_LABEL) {
                let _ = win.close();
            }
            let _ = thread::Builder::new()
                .name("qspace-quit-kill-cli".into())
                .spawn(cli::kill_and_wait_killable_children);
        }
        QuitDecision::ExitNow => {
            let app_handle = app.clone();
            let spawned = thread::Builder::new()
                .name("qspace-quit".into())
                .spawn(move || {
                    cli::kill_and_wait_killable_children();
                    app_handle.exit(0);
                });
            if spawned.is_err() {
                cli::kill_and_wait_killable_children();
                app.exit(0);
            }
        }
    }
}

fn handle_menu_event(
    app: &AppHandle<Wry>,
    id: &str,
    shared: &Arc<Mutex<SharedPaths>>,
    busy: &Arc<AtomicBool>,
    action_tx: &mpsc::Sender<WorkerAction>,
    coord_tx: &mpsc::Sender<CoordMsg>,
    command_state: &CommandState,
) {
    if id == ID_QUIT {
        handle_quit_request(app, command_state, coord_tx);
        return;
    }
    if command_state.is_quit_requested() {
        return;
    }

    match id {
        ID_OPEN_APP => {
            let _ = coord_tx.send(CoordMsg::Activity);
            crate::open_main_window(app);
        }
        ID_OPEN_FOLDER => {
            let _ = coord_tx.send(CoordMsg::Activity);
            let root = shared.lock().ok().and_then(|s| s.root.clone());
            if let Some(path) = root {
                let _ = enqueue_worker_action(busy, action_tx, WorkerAction::OpenFolder(path));
            }
        }
        ID_PAUSE => {
            let _ = coord_tx.send(CoordMsg::Activity);
            let socket = shared.lock().ok().and_then(|s| s.socket.clone());
            if let Some(sock) = socket {
                let _ = enqueue_worker_action(busy, action_tx, WorkerAction::Pause(sock));
            }
        }
        ID_RESUME => {
            let _ = coord_tx.send(CoordMsg::Activity);
            let socket = shared.lock().ok().and_then(|s| s.socket.clone());
            if let Some(sock) = socket {
                let _ = enqueue_worker_action(busy, action_tx, WorkerAction::Resume(sock));
            }
        }
        ID_START_SERVICE => {
            let _ = coord_tx.send(CoordMsg::Activity);
            if enqueue_worker_action(busy, action_tx, WorkerAction::StartService) {
                let _ = coord_tx.send(CoordMsg::StartServiceClicked);
            }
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
    state: TrayState,
    initial_view: TrayView,
    shared: Arc<Mutex<SharedPaths>>,
    tx: mpsc::Sender<CoordMsg>,
    rx: mpsc::Receiver<CoordMsg>,
    refresh_tx: mpsc::Sender<(PathBuf, RefreshToken)>,
    watch_config: WatchConfig,
    info_backoff: InfoPollBackoff,
    info_fn: FInfo,
    emit_event: FEmit,
    apply_tray: FApply,
) where
    FInfo: FnMut() -> Result<AgentInfo, AgentError>,
    FEmit: FnMut(Value),
    FApply: FnMut(TrayView, Option<TrayIcon>),
{
    run_coordinator_loop_with_hook(
        state,
        initial_view,
        shared,
        tx,
        rx,
        refresh_tx,
        watch_config,
        info_backoff,
        info_fn,
        || {},
        emit_event,
        apply_tray,
    );
}

#[allow(clippy::too_many_arguments)]
fn run_coordinator_loop_with_hook<FInfo, FAfterInfo, FEmit, FApply>(
    mut state: TrayState,
    initial_view: TrayView,
    shared: Arc<Mutex<SharedPaths>>,
    tx: mpsc::Sender<CoordMsg>,
    rx: mpsc::Receiver<CoordMsg>,
    refresh_tx: mpsc::Sender<(PathBuf, RefreshToken)>,
    watch_config: WatchConfig,
    mut info_backoff: InfoPollBackoff,
    mut info_fn: FInfo,
    mut after_info_hook: FAfterInfo,
    mut emit_event: FEmit,
    mut apply_tray: FApply,
) where
    FInfo: FnMut() -> Result<AgentInfo, AgentError>,
    FAfterInfo: FnMut(),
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
    let mut last_synced_root: Option<String> = state.effective_root().map(ToOwned::to_owned);
    let mut force_immediate_tray_apply = false;

    loop {
        let now = Instant::now();

        let poll_due = !state.finishing_setup
            && (force_info_poll
                || ((!state.service_running || pending_forced_refresh)
                    && next_info_poll.is_some_and(|due| now >= due)));
        if poll_due {
            force_info_poll = false;
            let force_restart = restart_watch_on_same_socket || pending_forced_restart;
            let gen_before = shared.lock().map(|g| g.paths_gen).unwrap_or(0);
            let info_res = info_fn();
            after_info_hook();

            match info_res {
                Ok(info) if !info.is_configured_and_signed_in() => {
                    let is_current = shared
                        .lock()
                        .map(|mut guard| {
                            if guard.paths_gen == gen_before {
                                guard.socket = None;
                                guard.root = None;
                                true
                            } else {
                                false
                            }
                        })
                        .unwrap_or(false);
                    if !is_current {
                        next_info_poll =
                            (!state.finishing_setup).then(|| Instant::now() + info_backoff.next_delay());
                    } else {
                        pending_forced_refresh = false;
                        pending_forced_restart = false;
                        restart_watch_on_same_socket = false;
                        let was_running = state.service_running;
                        watch_gate.drop_watcher();
                        watch_handle = None;
                        socket = None;
                        state.on_unconfigured();
                        refresh.on_watcher_reset();
                        last_synced_root = None;
                        if was_running {
                            emit_event(watch_event_payload(&WatchEvent::Disconnected));
                        }
                        next_info_poll = Some(Instant::now() + info_backoff.next_delay());
                    }
                }
                Ok(info) => {
                    let new_root = info.root.filter(|r| !r.is_empty());
                    let new_sock = info.socket.filter(|s| !s.is_empty()).map(PathBuf::from);
                    let is_current = shared
                        .lock()
                        .map(|mut guard| {
                            if guard.paths_gen == gen_before {
                                guard.socket = new_sock.clone();
                                guard.root = new_root.clone();
                                true
                            } else {
                                false
                            }
                        })
                        .unwrap_or(false);
                    if !is_current {
                        next_info_poll =
                            (!state.finishing_setup).then(|| Instant::now() + info_backoff.next_delay());
                    } else {
                        pending_forced_refresh = false;
                        pending_forced_restart = false;
                        restart_watch_on_same_socket = false;
                        state.configured = true;
                        state.root = new_root;
                        last_synced_root = state.effective_root().map(ToOwned::to_owned);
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
                            let still_current = shared
                                .lock()
                                .is_ok_and(|guard| guard.paths_gen == gen_before);
                            if still_current && let Some(sock_path) = new_sock {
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
                            Some(Instant::now() + info_backoff.next_delay())
                        };
                    }
                }
                Err(_) => {
                    let still_current = shared
                        .lock()
                        .is_ok_and(|guard| guard.paths_gen == gen_before);
                    if !still_current {
                        next_info_poll =
                            (!state.finishing_setup).then(|| Instant::now() + info_backoff.next_delay());
                    } else {
                        if !state.configured {
                            watch_gate.drop_watcher();
                            watch_handle = None;
                            refresh.on_watcher_reset();
                            socket = None;
                        }
                        // Keep any working connection intact and retry with backoff
                        // if disconnected or a forced refresh is pending.
                        next_info_poll = if !state.service_running || pending_forced_refresh {
                            Some(Instant::now() + info_backoff.next_delay())
                        } else {
                            None
                        };
                    }
                }
            }
        }

        let now = Instant::now();
        state.expire_rpc_error(now);

        let current_root = state.effective_root().map(ToOwned::to_owned);
        if current_root != last_synced_root {
            if let Ok(mut guard) = shared.lock() {
                guard.root = current_root.clone();
            }
            last_synced_root = current_root;
        }

        let view = model::derive(&state.as_input(now));
        if force_immediate_tray_apply {
            force_immediate_tray_apply = false;
            throttler = TrayThrottler::new(THROTTLE_INTERVAL);
            let _ = throttler.push(view.clone(), now);
            let prev_icon = last_applied_icon;
            last_applied_icon = Some(view.icon);
            apply_tray(view, prev_icon);
        } else if let Some(emitted) = throttler.push(view, now) {
            let prev_icon = last_applied_icon;
            last_applied_icon = Some(emitted.icon);
            apply_tray(emitted, prev_icon);
        }

        let deadline = [
            throttler.next_flush_at(),
            state.next_running_cycle_deadline(now),
            state.next_rpc_error_deadline(now),
            state.next_cleanup_deadline(now),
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
                        info_backoff.reset();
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
                        info_backoff.reset();
                        if !state.finishing_setup {
                            next_info_poll = Some(Instant::now() + info_backoff.next_delay());
                        }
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
                info_backoff.reset();
            }
            CoordMsg::StartServiceOk => {
                state.start_service_error = None;
                info_backoff.reset();
                if !state.service_running && !state.finishing_setup {
                    force_info_poll = true;
                    restart_watch_on_same_socket = true;
                }
            }
            CoordMsg::StartServiceError(err) => {
                if !state.service_running {
                    state.start_service_error = Some(err);
                }
            }
            CoordMsg::UpdatePaths { root } => {
                state.root = root;
                state.status.root = None;
                last_synced_root = state.effective_root().map(ToOwned::to_owned);
            }
            CoordMsg::RefreshInfo { restart_watcher } => {
                if !state.finishing_setup {
                    info_backoff.reset();
                    force_info_poll = true;
                    pending_forced_refresh = true;
                    if restart_watcher {
                        pending_forced_restart = true;
                        restart_watch_on_same_socket = true;
                    }
                }
            }
            CoordMsg::LoggedOut { paths_gen } => {
                let was_running = state.service_running;
                pending_forced_refresh = false;
                pending_forced_restart = false;
                restart_watch_on_same_socket = false;
                watch_gate.drop_watcher();
                watch_handle = None;
                socket = None;
                state.on_unconfigured();
                refresh.on_watcher_reset();
                let is_current = shared
                    .lock()
                    .map(|mut guard| {
                        if guard.paths_gen == paths_gen {
                            guard.socket = None;
                            guard.root = None;
                            true
                        } else {
                            false
                        }
                    })
                    .unwrap_or(false);
                last_synced_root = None;
                if was_running {
                    emit_event(watch_event_payload(&WatchEvent::Disconnected));
                }
                if is_current {
                    force_immediate_tray_apply = true;
                }
                info_backoff.reset();
                if !state.finishing_setup {
                    force_info_poll = true;
                }
            }
            CoordMsg::Activity => {
                info_backoff.reset();
                if let Some(due) = next_info_poll {
                    let soon = now + info_backoff.peek_delay();
                    if due > soon {
                        next_info_poll = Some(soon);
                    }
                }
            }
            CoordMsg::FinishingSetup => {
                if !state.finishing_setup {
                    state.finishing_setup = true;
                    force_immediate_tray_apply = true;
                }
                next_info_poll = None;
                force_info_poll = false;
            }
            #[cfg(test)]
            CoordMsg::Shutdown => break,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    #[test]
    fn embedded_tray_icons_decode_as_64x64_png() {
        for icon in [
            TrayIcon::Ok,
            TrayIcon::Sync,
            TrayIcon::Paused,
            TrayIcon::Error,
            TrayIcon::Cleanup,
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

        // Case 3: not paused -> must NOT send `resume`.
        let sock_running = dir.path().join("running.sock");
        let listener = UnixListener::bind(&sock_running).unwrap();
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
            writeln!(s1, r#"{{"ok":true,"paused":false}}"#).unwrap();

            listener.set_nonblocking(true).unwrap();
            thread::sleep(Duration::from_millis(50));
            assert!(
                listener.accept().is_err(),
                "resume must not be sent when status.paused is false"
            );
        });

        assert_eq!(
            safe_resume_with_payload(&sock_running, &json!({ "cmd": "resume" })),
            SafeResumeOutcome::Resumed(json!({ "ok": true, "was_paused": false }))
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
                InfoPollBackoff::new(vec![Duration::from_millis(40)]),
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
                InfoPollBackoff::new(vec![Duration::from_millis(40)]),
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

    #[cfg(unix)]
    #[test]
    fn coordinator_treats_signed_out_as_unconfigured_drops_watcher_and_clears_paths() {
        use std::io::{BufRead, BufReader, Write};
        use std::os::unix::net::UnixListener;
        use tempfile::tempdir;

        let dir = tempdir().unwrap();
        let sock = dir.path().join("signed_out.sock");
        let listener = UnixListener::bind(&sock).unwrap();

        let (srv_stop_tx, srv_stop_rx) = mpsc::channel::<()>();
        let srv = thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut line = String::new();
            BufReader::new(stream.try_clone().unwrap())
                .read_line(&mut line)
                .unwrap();
            writeln!(stream, r#"{{"ok":true,"subscribed":true,"protocol":1}}"#).unwrap();
            writeln!(stream, r#"{{"event":"status","status":{{"root":"/r1"}}}}"#).unwrap();
            let _ = srv_stop_rx.recv_timeout(Duration::from_secs(3));
        });

        let signed_in = Arc::new(AtomicBool::new(true));
        let signed_in_fn = Arc::clone(&signed_in);
        let sock_fn = sock.clone();

        let (emitted_tx, emitted_rx) = mpsc::channel::<Value>();
        let (views_tx, views_rx) = mpsc::channel::<TrayView>();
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
                InfoPollBackoff::new(vec![Duration::from_millis(40)]),
                move || {
                    let is_signed_in = signed_in_fn.load(Ordering::Acquire);
                    Ok(AgentInfo {
                        version: "0.5.0".into(),
                        configured: true,
                        signed_in: is_signed_in,
                        autostart: false,
                        running: is_signed_in,
                        socket: Some(sock_fn.to_string_lossy().into_owned()),
                        root: Some("/r1".into()),
                        node_id: Some("n1".into()),
                        name: Some("PC".into()),
                        hub_url: None,
                        email: None,
                        default_root: None,
                    })
                },
                move |payload| {
                    let _ = emitted_tx.send(payload);
                },
                move |view, _prev| {
                    let _ = views_tx.send(view);
                },
            );
        });

        assert_eq!(
            emitted_rx.recv_timeout(Duration::from_secs(2)).unwrap(),
            json!({"type": "connected", "status": {"root": "/r1"}})
        );
        // Wait for the throttled tray update to show "Синхронизировано" before logging out.
        let synced_view = views_rx.recv_timeout(Duration::from_secs(2)).unwrap();
        assert_eq!(synced_view.line, "Синхронизировано");

        // Simulate `qspace-agent logout`: configured remains true, signed_in becomes false.
        signed_in.store(false, Ordering::Release);
        coord_tx
            .send(CoordMsg::RefreshInfo {
                restart_watcher: false,
            })
            .unwrap();

        assert_eq!(
            emitted_rx.recv_timeout(Duration::from_secs(2)).unwrap(),
            json!({"type": "disconnected"})
        );

        // Wait for the throttled tray update to reflect unconfigured state.
        let deadline = Instant::now() + Duration::from_secs(2);
        let mut saw_unconfigured = false;
        while Instant::now() < deadline {
            if let Ok(view) = views_rx.recv_timeout(Duration::from_millis(100))
                && view.line == "Компьютер не подключён"
                && view.pause == PauseItem::Disabled
                && !view.open_folder
            {
                saw_unconfigured = true;
                break;
            }
        }
        assert!(
            saw_unconfigured,
            "signed-out PC must transition tray to unconfigured"
        );
        assert_eq!(shared.lock().unwrap().socket, None);
        assert_eq!(shared.lock().unwrap().root, None);

        let _ = coord_tx.send(CoordMsg::Shutdown);
        let _ = srv_stop_tx.send(());
        handle.join().unwrap();
        srv.join().unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn coordinator_refresh_info_without_restart_does_not_emit_duplicate_disconnected() {
        use std::io::{BufRead, BufReader, Write};
        use std::os::unix::net::UnixListener;
        use tempfile::tempdir;

        let dir = tempdir().unwrap();
        let sock = dir.path().join("stop.sock");
        let listener = UnixListener::bind(&sock).unwrap();

        let (close_tx, close_rx) = mpsc::channel::<()>();
        let sock_srv = sock.clone();
        let srv = thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut line = String::new();
            BufReader::new(stream.try_clone().unwrap())
                .read_line(&mut line)
                .unwrap();
            writeln!(stream, r#"{{"ok":true,"subscribed":true,"protocol":1}}"#).unwrap();
            writeln!(stream, r#"{{"event":"status","status":{{"root":"/r1"}}}}"#).unwrap();
            let _ = close_rx.recv_timeout(Duration::from_secs(2));
            drop(stream);
            drop(listener);
            let _ = std::fs::remove_file(&sock_srv);
        });

        let sock_fn = sock.clone();
        let (emitted_tx, emitted_rx) = mpsc::channel::<Value>();
        let shared = Arc::new(Mutex::new(SharedPaths::default()));
        let (coord_tx, coord_rx) = mpsc::channel::<CoordMsg>();
        let (refresh_tx, _refresh_rx) = mpsc::channel::<(PathBuf, RefreshToken)>();

        let watch_cfg = WatchConfig {
            reconnect_delays: vec![Duration::from_millis(50)],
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
                watch_cfg,
                InfoPollBackoff::new(vec![Duration::from_millis(500)]),
                move || {
                    Ok(AgentInfo {
                        version: "0.5.0".into(),
                        configured: true,
                        signed_in: true,
                        autostart: false,
                        running: false,
                        socket: Some(sock_fn.to_string_lossy().into_owned()),
                        root: Some("/r1".into()),
                        node_id: Some("n1".into()),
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
            json!({"type": "connected", "status": {"root": "/r1"}})
        );

        // Stop the service -> existing watcher emits exactly ONE disconnected.
        let _ = close_tx.send(());
        srv.join().unwrap();
        assert_eq!(
            emitted_rx.recv_timeout(Duration::from_secs(2)).unwrap(),
            json!({"type": "disconnected"})
        );

        // Now simulate `desktop_service("stop")` calling `refresh_info(false)`.
        coord_tx
            .send(CoordMsg::RefreshInfo {
                restart_watcher: false,
            })
            .unwrap();

        assert!(
            emitted_rx.recv_timeout(Duration::from_millis(200)).is_err(),
            "refresh_info(false) after service stop must not emit a second disconnected event"
        );

        let _ = coord_tx.send(CoordMsg::Shutdown);
        handle.join().unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn coordinator_does_not_clobber_updated_root_on_transient_info_error() {
        let shared = Arc::new(Mutex::new(SharedPaths::default()));
        let (coord_tx, coord_rx) = mpsc::channel::<CoordMsg>();
        let (refresh_tx, _refresh_rx) = mpsc::channel::<(PathBuf, RefreshToken)>();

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
                WatchConfig::default(),
                InfoPollBackoff::new(vec![Duration::from_millis(30)]),
                || Err(AgentError::new("io_error", "transient")),
                |_payload| {},
                |_view, _prev| {},
            );
        });

        let coord = AgentCoordinator {
            coord_tx: coord_tx.clone(),
            shared: Arc::clone(&shared),
        };
        // Wait for initial failing poll, then simulate desktop_setup updating paths.
        thread::sleep(Duration::from_millis(50));
        coord.update_paths(
            Some(PathBuf::from("/tmp/new.sock")),
            Some("/home/u/NewRoot".into()),
        );
        coord.refresh_info(true);

        // Give coordinator several failing info poll ticks; shared.root must stay intact.
        thread::sleep(Duration::from_millis(120));
        assert_eq!(coord.root().as_deref(), Some("/home/u/NewRoot"));

        let _ = coord_tx.send(CoordMsg::Shutdown);
        handle.join().unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn coordinator_backs_off_info_polls_and_resets_on_activity_and_refresh() {
        let (poll_tx, poll_rx) = mpsc::channel::<Instant>();
        let shared = Arc::new(Mutex::new(SharedPaths::default()));
        let (coord_tx, coord_rx) = mpsc::channel::<CoordMsg>();
        let (refresh_tx, _refresh_rx) = mpsc::channel::<(PathBuf, RefreshToken)>();

        let initial_state = TrayState::default();
        let initial_view = model::derive(&initial_state.as_input(Instant::now()));
        let coord_tx_bg = coord_tx.clone();
        let shared_bg = Arc::clone(&shared);

        // Schedule: 40ms -> 150ms -> 600ms
        let backoff = InfoPollBackoff::new(vec![
            Duration::from_millis(40),
            Duration::from_millis(150),
            Duration::from_millis(600),
        ]);

        let handle = thread::spawn(move || {
            run_coordinator_loop(
                initial_state,
                initial_view,
                shared_bg,
                coord_tx_bg,
                coord_rx,
                refresh_tx,
                WatchConfig::default(),
                backoff,
                move || {
                    let _ = poll_tx.send(Instant::now());
                    Ok(AgentInfo {
                        version: "0.5.0".into(),
                        configured: false,
                        signed_in: false,
                        autostart: false,
                        running: false,
                        socket: None,
                        root: None,
                        node_id: None,
                        name: None,
                        hub_url: None,
                        email: None,
                        default_root: None,
                    })
                },
                |_payload| {},
                |_view, _prev| {},
            );
        });

        let t0 = poll_rx.recv_timeout(Duration::from_secs(1)).unwrap();
        let t1 = poll_rx.recv_timeout(Duration::from_secs(1)).unwrap();
        let t2 = poll_rx.recv_timeout(Duration::from_secs(1)).unwrap();

        let d01 = t1.saturating_duration_since(t0);
        let d12 = t2.saturating_duration_since(t1);
        assert!(
            d12 > d01 + Duration::from_millis(50),
            "expected poll interval to back off: d01={d01:?}, d12={d12:?}"
        );

        // Next poll is now scheduled 600ms away; sending Activity must pull it in to <= 40ms.
        let before_activity = Instant::now();
        coord_tx.send(CoordMsg::Activity).unwrap();
        let t3 = poll_rx.recv_timeout(Duration::from_millis(250)).unwrap();
        assert!(
            t3.saturating_duration_since(before_activity) < Duration::from_millis(200),
            "Activity must pull in backed-off poll, took {:?}",
            t3.saturating_duration_since(before_activity)
        );

        // StartServiceOk resets backoff and polls immediately.
        let before_start = Instant::now();
        coord_tx.send(CoordMsg::StartServiceOk).unwrap();
        let t4 = poll_rx.recv_timeout(Duration::from_millis(200)).unwrap();
        assert!(
            t4.saturating_duration_since(before_start) < Duration::from_millis(120),
            "StartServiceOk must trigger immediate poll"
        );

        let _ = coord_tx.send(CoordMsg::Shutdown);
        handle.join().unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn coordinator_finishing_setup_switches_tray_line_immediately() {
        let (views_tx, views_rx) = mpsc::channel::<TrayView>();
        let shared = Arc::new(Mutex::new(SharedPaths::default()));
        let (coord_tx, coord_rx) = mpsc::channel::<CoordMsg>();
        let (refresh_tx, _refresh_rx) = mpsc::channel::<(PathBuf, RefreshToken)>();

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
                WatchConfig::default(),
                InfoPollBackoff::new(vec![Duration::from_secs(60)]),
                || Err(AgentError::new("agent_missing", "missing")),
                |_payload| {},
                move |view, _prev| {
                    let _ = views_tx.send(view);
                },
            );
        });

        let start = Instant::now();
        coord_tx.send(CoordMsg::FinishingSetup).unwrap();
        let view = views_rx.recv_timeout(Duration::from_millis(250)).unwrap();
        assert!(
            start.elapsed() < Duration::from_millis(250),
            "FinishingSetup should bypass throttle"
        );
        assert_eq!(view.line, "Завершаю подключение…");
        assert_eq!(view.icon, TrayIcon::Sync);
        assert_eq!(view.pause, PauseItem::Disabled);
        assert!(!view.open_folder);

        let _ = coord_tx.send(CoordMsg::Shutdown);
        handle.join().unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn coordinator_shows_not_connected_after_logout_even_when_service_already_stopped() {
        use std::sync::atomic::{AtomicUsize, Ordering};

        let (views_tx, views_rx) = mpsc::channel::<TrayView>();
        let shared = Arc::new(Mutex::new(SharedPaths::default()));
        let (coord_tx, coord_rx) = mpsc::channel::<CoordMsg>();
        let (refresh_tx, _refresh_rx) = mpsc::channel::<(PathBuf, RefreshToken)>();

        let step = Arc::new(AtomicUsize::new(0));
        let step_cb = Arc::clone(&step);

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
                WatchConfig::default(),
                InfoPollBackoff::new(vec![Duration::from_secs(60)]),
                move || {
                    let s = step_cb.load(Ordering::SeqCst);
                    if s == 0 {
                        // Service is configured & signed in, but stopped (no socket).
                        Ok(AgentInfo {
                            version: "0.6.0".into(),
                            configured: true,
                            signed_in: true,
                            autostart: false,
                            running: false,
                            socket: None,
                            root: Some("/home/u/QSpace".into()),
                            node_id: Some("n1".into()),
                            name: Some("PC".into()),
                            hub_url: Some("https://hub.example".into()),
                            email: Some("u@example.com".into()),
                            default_root: Some("/home/u/QSpace".into()),
                        })
                    } else {
                        // After desktop_logout: configured: true, signed_in: false.
                        Ok(AgentInfo {
                            version: "0.6.0".into(),
                            configured: true,
                            signed_in: false,
                            autostart: false,
                            running: false,
                            socket: None,
                            root: Some("/home/u/QSpace".into()),
                            node_id: Some("n1".into()),
                            name: Some("PC".into()),
                            hub_url: Some("https://hub.example".into()),
                            email: None,
                            default_root: Some("/home/u/QSpace".into()),
                        })
                    }
                },
                |_payload| {},
                move |view, _prev| {
                    let _ = views_tx.send(view);
                },
            );
        });

        // Wait for initial "Служба не запущена" view.
        let deadline = Instant::now() + Duration::from_secs(2);
        let mut saw_stopped = false;
        while Instant::now() < deadline {
            if let Ok(v) = views_rx.recv_timeout(Duration::from_millis(200))
                && v.line == "Служба не запущена"
            {
                saw_stopped = true;
                break;
            }
        }
        assert!(saw_stopped, "expected initial 'Служба не запущена' view");

        // Simulate desktop_logout -> refresh_info(false)
        step.store(1, Ordering::SeqCst);
        coord_tx
            .send(CoordMsg::RefreshInfo {
                restart_watcher: false,
            })
            .unwrap();

        let deadline = Instant::now() + Duration::from_secs(2);
        let mut saw_not_connected = false;
        while Instant::now() < deadline {
            if let Ok(v) = views_rx.recv_timeout(Duration::from_millis(200))
                && v.line == "Компьютер не подключён"
            {
                assert_eq!(v.pause, PauseItem::Disabled);
                assert!(!v.open_folder);
                saw_not_connected = true;
                break;
            }
        }
        assert!(
            saw_not_connected,
            "expected 'Компьютер не подключён' after logout"
        );

        let _ = coord_tx.send(CoordMsg::Shutdown);
        handle.join().unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn coordinator_logout_closes_active_watcher_even_when_followup_info_fails() {
        use std::io::{BufRead, BufReader, Write};
        use std::os::unix::net::UnixListener;
        use std::sync::atomic::{AtomicUsize, Ordering};
        use tempfile::tempdir;

        let dir = tempdir().unwrap();
        let sock = dir.path().join("active.sock");
        let listener = UnixListener::bind(&sock).unwrap();

        let (eof_tx, eof_rx) = mpsc::channel::<()>();
        let srv = thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut reader = BufReader::new(stream.try_clone().unwrap());
            let mut line = String::new();
            reader.read_line(&mut line).unwrap();
            writeln!(stream, r#"{{"ok":true,"subscribed":true,"protocol":1}}"#).unwrap();
            writeln!(
                stream,
                r#"{{"event":"status","status":{{"paused":false,"root":"/home/u/QSpace"}}}}"#
            )
            .unwrap();
            // Block until client closes the watcher socket.
            line.clear();
            let n = reader.read_line(&mut line).unwrap_or(0);
            assert_eq!(n, 0, "expected watcher socket EOF on logout");
            let _ = eof_tx.send(());
        });

        let (events_tx, events_rx) = mpsc::channel::<Value>();
        let (views_tx, views_rx) = mpsc::channel::<TrayView>();
        let (fail_info_tx, fail_info_rx) = mpsc::channel::<()>();

        let shared = Arc::new(Mutex::new(SharedPaths::default()));
        let (coord_tx, coord_rx) = mpsc::channel::<CoordMsg>();
        let (refresh_tx, _refresh_rx) = mpsc::channel::<(PathBuf, RefreshToken)>();

        let coord = AgentCoordinator {
            coord_tx: coord_tx.clone(),
            shared: Arc::clone(&shared),
        };

        let calls = Arc::new(AtomicUsize::new(0));
        let sock_str = sock.to_string_lossy().into_owned();
        let initial_state = TrayState::default();
        let initial_view = model::derive(&initial_state.as_input(Instant::now()));

        let handle = thread::spawn(move || {
            run_coordinator_loop(
                initial_state,
                initial_view,
                shared,
                coord_tx,
                coord_rx,
                refresh_tx,
                WatchConfig {
                    reconnect_delays: vec![Duration::from_millis(20)],
                    read_timeout: Duration::from_millis(50),
                    snapshot_fallback_timeout: Duration::from_millis(120),
                },
                InfoPollBackoff::new(vec![Duration::from_secs(60)]),
                move || {
                    if calls.fetch_add(1, Ordering::SeqCst) == 0 {
                        Ok(AgentInfo {
                            version: "0.6.0".into(),
                            configured: true,
                            signed_in: true,
                            autostart: false,
                            running: true,
                            socket: Some(sock_str.clone()),
                            root: Some("/home/u/QSpace".into()),
                            node_id: Some("n1".into()),
                            name: Some("PC".into()),
                            hub_url: Some("https://hub.example".into()),
                            email: Some("u@example.com".into()),
                            default_root: Some("/home/u/QSpace".into()),
                        })
                    } else {
                        let _ = fail_info_tx.send(());
                        Err(AgentError::new("io_error", "transient info failure"))
                    }
                },
                move |payload| {
                    let _ = events_tx.send(payload);
                },
                move |view, _prev| {
                    let _ = views_tx.send(view);
                },
            );
        });

        // Wait for watcher to connect.
        let ev = events_rx.recv_timeout(Duration::from_secs(2)).unwrap();
        assert_eq!(ev["type"], "connected");

        // Trigger logout while watcher is active and follow-up info will fail.
        coord.on_logged_out();

        // Active watcher socket must be closed promptly.
        eof_rx
            .recv_timeout(Duration::from_secs(2))
            .expect("watcher socket must be closed on logout");

        // Disconnected event must be emitted.
        let ev2 = events_rx.recv_timeout(Duration::from_secs(2)).unwrap();
        assert_eq!(ev2["type"], "disconnected");

        // Follow-up info_fn ran and failed, yet paths stay cleared and tray is unconfigured.
        fail_info_rx
            .recv_timeout(Duration::from_secs(2))
            .expect("follow-up info poll must run");

        let deadline = Instant::now() + Duration::from_secs(2);
        let mut saw_not_connected = false;
        while Instant::now() < deadline {
            if let Ok(v) = views_rx.recv_timeout(Duration::from_millis(200))
                && v.line == "Компьютер не подключён"
            {
                assert_eq!(v.pause, PauseItem::Disabled);
                assert!(!v.open_folder);
                saw_not_connected = true;
                break;
            }
        }
        assert!(
            saw_not_connected,
            "tray must show 'Компьютер не подключён' even when follow-up info fails"
        );
        assert_eq!(coord.socket(), None);
        assert_eq!(coord.root(), None);

        let _ = coord.coord_tx.send(CoordMsg::Shutdown);
        handle.join().unwrap();
        srv.join().unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn coordinator_logout_while_info_in_flight_discards_stale_signed_in_result() {
        use std::os::unix::net::UnixListener;
        use std::sync::atomic::{AtomicUsize, Ordering};
        use tempfile::tempdir;

        let dir = tempdir().unwrap();
        let old_sock = dir.path().join("old.sock");
        let l_old = UnixListener::bind(&old_sock).unwrap();
        l_old.set_nonblocking(true).unwrap();

        let (in_info_tx, in_info_rx) = mpsc::channel::<()>();
        let (unblock_info_tx, unblock_info_rx) = mpsc::channel::<()>();
        let (post_logout_info_tx, post_logout_info_rx) = mpsc::channel::<()>();
        let (views_tx, views_rx) = mpsc::channel::<TrayView>();

        let shared = Arc::new(Mutex::new(SharedPaths::default()));
        let (coord_tx, coord_rx) = mpsc::channel::<CoordMsg>();
        let (refresh_tx, _refresh_rx) = mpsc::channel::<(PathBuf, RefreshToken)>();

        let coord = AgentCoordinator {
            coord_tx: coord_tx.clone(),
            shared: Arc::clone(&shared),
        };

        let calls = Arc::new(AtomicUsize::new(0));
        let old_sock_str = old_sock.to_string_lossy().into_owned();
        let initial_state = TrayState::default();
        let initial_view = model::derive(&initial_state.as_input(Instant::now()));

        let handle = thread::spawn(move || {
            run_coordinator_loop(
                initial_state,
                initial_view,
                shared,
                coord_tx,
                coord_rx,
                refresh_tx,
                WatchConfig::default(),
                InfoPollBackoff::new(vec![Duration::from_secs(60)]),
                move || {
                    if calls.fetch_add(1, Ordering::SeqCst) == 0 {
                        let _ = in_info_tx.send(());
                        let _ = unblock_info_rx.recv();
                        // Stale pre-logout info returning after logout already completed.
                        Ok(AgentInfo {
                            version: "0.6.0".into(),
                            configured: true,
                            signed_in: true,
                            autostart: false,
                            running: false,
                            socket: Some(old_sock_str.clone()),
                            root: Some("/old/root".into()),
                            node_id: Some("n-old".into()),
                            name: Some("OldPC".into()),
                            hub_url: Some("https://hub.example".into()),
                            email: Some("u@example.com".into()),
                            default_root: Some("/home/u/QSpace".into()),
                        })
                    } else {
                        let _ = post_logout_info_tx.send(());
                        Ok(AgentInfo {
                            version: "0.6.0".into(),
                            configured: true,
                            signed_in: false,
                            autostart: false,
                            running: false,
                            socket: None,
                            root: Some("/old/root".into()),
                            node_id: Some("n-old".into()),
                            name: Some("OldPC".into()),
                            hub_url: Some("https://hub.example".into()),
                            email: None,
                            default_root: Some("/home/u/QSpace".into()),
                        })
                    }
                },
                |_payload| {},
                move |view, _prev| {
                    let _ = views_tx.send(view);
                },
            );
        });

        // Wait deterministically until info_fn call 0 is mid-flight.
        in_info_rx
            .recv_timeout(Duration::from_secs(2))
            .expect("info_fn call 0 must start");

        // Logout races with the in-flight info_fn call.
        coord.on_logged_out();

        // Release stale signed_in: true result from call 0.
        unblock_info_tx.send(()).unwrap();

        // Wait until the post-logout info_fn call 1 finishes.
        post_logout_info_rx
            .recv_timeout(Duration::from_secs(2))
            .expect("post-logout info_fn call 1 must run");

        // Stale paths must never have been restored, and old_sock must never have been connected.
        assert_eq!(coord.socket(), None);
        assert_eq!(coord.root(), None);
        assert!(
            l_old.accept().is_err(),
            "old_sock must never receive a watcher connection from stale info"
        );

        // Shut down and verify no tray view ever regressed to "Служба не запущена".
        let _ = coord.coord_tx.send(CoordMsg::Shutdown);
        handle.join().unwrap();

        let mut last_view = None;
        while let Ok(v) = views_rx.try_recv() {
            assert_ne!(
                v.line, "Служба не запущена",
                "stale info must never switch tray to 'Служба не запущена'"
            );
            last_view = Some(v);
        }
        let final_view = last_view.expect("expected at least one tray view");
        assert_eq!(final_view.line, "Компьютер не подключён");
        assert_eq!(final_view.pause, PauseItem::Disabled);
        assert!(!final_view.open_folder);
    }

    #[cfg(unix)]
    #[test]
    fn coordinator_new_setup_right_after_logout_is_not_dropped_by_epoch() {
        use std::io::{BufRead, BufReader, Write};
        use std::os::unix::net::UnixListener;
        use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
        use tempfile::tempdir;

        let dir = tempdir().unwrap();
        let old_sock = dir.path().join("old.sock");
        let new_sock = dir.path().join("new.sock");
        let l_old = UnixListener::bind(&old_sock).unwrap();
        l_old.set_nonblocking(true).unwrap();
        let l_new = UnixListener::bind(&new_sock).unwrap();

        let (stop_srv_tx, stop_srv_rx) = mpsc::channel::<()>();
        let stop_flag = Arc::new(AtomicBool::new(false));
        let stop_flag_srv = Arc::clone(&stop_flag);
        let new_sock_for_poke = new_sock.clone();

        let srv = thread::spawn(move || {
            while !stop_flag_srv.load(Ordering::Acquire) {
                let Ok((mut stream, _)) = l_new.accept() else {
                    break;
                };
                if stop_flag_srv.load(Ordering::Acquire) {
                    break;
                }
                let mut reader = BufReader::new(stream.try_clone().unwrap());
                let mut line = String::new();
                if reader.read_line(&mut line).unwrap_or(0) == 0 {
                    continue;
                }
                let _ = writeln!(stream, r#"{{"ok":true,"subscribed":true,"protocol":1}}"#);
                let _ = writeln!(
                    stream,
                    r#"{{"event":"status","status":{{"paused":false,"root":"/new/root"}}}}"#
                );
                // Keep connection open until watcher drops or test ends.
                line.clear();
                let _ = reader.read_line(&mut line);
            }
            let _ = stop_srv_rx.try_recv();
        });

        let (in_info_tx, in_info_rx) = mpsc::channel::<()>();
        let (unblock_info_tx, unblock_info_rx) = mpsc::channel::<()>();
        let (events_tx, events_rx) = mpsc::channel::<Value>();
        let (views_tx, views_rx) = mpsc::channel::<TrayView>();

        let shared = Arc::new(Mutex::new(SharedPaths::default()));
        let (coord_tx, coord_rx) = mpsc::channel::<CoordMsg>();
        let (refresh_tx, _refresh_rx) = mpsc::channel::<(PathBuf, RefreshToken)>();

        let coord = AgentCoordinator {
            coord_tx: coord_tx.clone(),
            shared: Arc::clone(&shared),
        };

        let calls = Arc::new(AtomicUsize::new(0));
        let old_sock_str = old_sock.to_string_lossy().into_owned();
        let new_sock_str = new_sock.to_string_lossy().into_owned();
        let initial_state = TrayState::default();
        let initial_view = model::derive(&initial_state.as_input(Instant::now()));

        let handle = thread::spawn(move || {
            run_coordinator_loop(
                initial_state,
                initial_view,
                shared,
                coord_tx,
                coord_rx,
                refresh_tx,
                WatchConfig {
                    reconnect_delays: vec![Duration::from_millis(20)],
                    read_timeout: Duration::from_millis(50),
                    snapshot_fallback_timeout: Duration::from_millis(120),
                },
                InfoPollBackoff::new(vec![Duration::from_secs(60)]),
                move || {
                    if calls.fetch_add(1, Ordering::SeqCst) == 0 {
                        let _ = in_info_tx.send(());
                        let _ = unblock_info_rx.recv();
                        // Stale pre-logout info (must be discarded by epoch).
                        Ok(AgentInfo {
                            version: "0.6.0".into(),
                            configured: true,
                            signed_in: true,
                            autostart: false,
                            running: true,
                            socket: Some(old_sock_str.clone()),
                            root: Some("/old/root".into()),
                            node_id: Some("n-old".into()),
                            name: Some("OldPC".into()),
                            hub_url: Some("https://hub.example".into()),
                            email: Some("old@example.com".into()),
                            default_root: Some("/home/u/QSpace".into()),
                        })
                    } else {
                        // Fresh post-setup info (must NOT be dropped by epoch).
                        Ok(AgentInfo {
                            version: "0.6.0".into(),
                            configured: true,
                            signed_in: true,
                            autostart: false,
                            running: true,
                            socket: Some(new_sock_str.clone()),
                            root: Some("/new/root".into()),
                            node_id: Some("n-new".into()),
                            name: Some("NewPC".into()),
                            hub_url: Some("https://hub.example".into()),
                            email: Some("new@example.com".into()),
                            default_root: Some("/home/u/QSpace".into()),
                        })
                    }
                },
                move |payload| {
                    let _ = events_tx.send(payload);
                },
                move |view, _prev| {
                    let _ = views_tx.send(view);
                },
            );
        });

        // Wait until stale pre-logout info_fn call 0 is mid-flight.
        in_info_rx
            .recv_timeout(Duration::from_secs(2))
            .expect("info_fn call 0 must start");

        // Logout followed immediately by a new login (`desktop_setup` sequence).
        coord.on_logged_out();
        coord.update_paths(Some(new_sock.clone()), Some("/new/root".into()));
        coord.refresh_info(true);

        // Release stale call 0.
        unblock_info_tx.send(()).unwrap();

        // Coordinator must connect to new_sock and emit connected with /new/root.
        let deadline = Instant::now() + Duration::from_secs(2);
        let mut connected_new = false;
        while Instant::now() < deadline {
            if let Ok(ev) = events_rx.recv_timeout(Duration::from_millis(200))
                && ev["type"] == "connected"
                && ev["status"]["root"] == "/new/root"
            {
                connected_new = true;
                break;
            }
        }
        assert!(
            connected_new,
            "new setup right after logout must connect to new_sock"
        );
        assert_eq!(coord.socket(), Some(new_sock));
        assert_eq!(coord.root().as_deref(), Some("/new/root"));
        assert!(
            l_old.accept().is_err(),
            "old_sock must never receive a connection"
        );

        // Tray must reach "Синхронизировано".
        let deadline = Instant::now() + Duration::from_secs(2);
        let mut saw_synced = false;
        while Instant::now() < deadline {
            if let Ok(v) = views_rx.recv_timeout(Duration::from_millis(200))
                && v.line == "Синхронизировано"
                && v.open_folder
            {
                saw_synced = true;
                break;
            }
        }
        assert!(saw_synced, "tray must reach 'Синхронизировано' after new setup");

        let _ = coord.coord_tx.send(CoordMsg::Shutdown);
        handle.join().unwrap();

        // Wake the accept loop cleanly so srv joins without timeout.
        stop_flag.store(true, Ordering::Release);
        let _ = stop_srv_tx.send(());
        let _ = std::os::unix::net::UnixStream::connect(&new_sock_for_poke);
        srv.join().unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn coordinator_logout_between_info_return_and_write_does_not_overwrite_or_spawn_watcher() {
        use std::os::unix::net::UnixListener;
        use std::sync::atomic::{AtomicUsize, Ordering};
        use tempfile::tempdir;

        let dir = tempdir().unwrap();
        let old_sock = dir.path().join("old-hook.sock");
        let l_old = UnixListener::bind(&old_sock).unwrap();
        l_old.set_nonblocking(true).unwrap();

        let (after_info_tx, after_info_rx) = mpsc::channel::<()>();
        let (proceed_tx, proceed_rx) = mpsc::channel::<()>();
        let (post_logout_info_tx, post_logout_info_rx) = mpsc::channel::<()>();
        let (views_tx, views_rx) = mpsc::channel::<TrayView>();

        let shared = Arc::new(Mutex::new(SharedPaths::default()));
        let (coord_tx, coord_rx) = mpsc::channel::<CoordMsg>();
        let (refresh_tx, _refresh_rx) = mpsc::channel::<(PathBuf, RefreshToken)>();

        let coord = AgentCoordinator {
            coord_tx: coord_tx.clone(),
            shared: Arc::clone(&shared),
        };

        let info_calls = Arc::new(AtomicUsize::new(0));
        let hook_calls = Arc::new(AtomicUsize::new(0));
        let old_sock_str = old_sock.to_string_lossy().into_owned();
        let initial_state = TrayState::default();
        let initial_view = model::derive(&initial_state.as_input(Instant::now()));

        let handle = thread::spawn(move || {
            run_coordinator_loop_with_hook(
                initial_state,
                initial_view,
                shared,
                coord_tx,
                coord_rx,
                refresh_tx,
                WatchConfig::default(),
                InfoPollBackoff::new(vec![Duration::from_secs(60)]),
                move || {
                    if info_calls.fetch_add(1, Ordering::SeqCst) == 0 {
                        Ok(AgentInfo {
                            version: "0.6.0".into(),
                            configured: true,
                            signed_in: true,
                            autostart: false,
                            running: true,
                            socket: Some(old_sock_str.clone()),
                            root: Some("/old/root".into()),
                            node_id: Some("n-old".into()),
                            name: Some("OldPC".into()),
                            hub_url: Some("https://hub.example".into()),
                            email: Some("old@example.com".into()),
                            default_root: Some("/home/u/QSpace".into()),
                        })
                    } else {
                        let _ = post_logout_info_tx.send(());
                        Ok(AgentInfo {
                            version: "0.6.0".into(),
                            configured: true,
                            signed_in: false,
                            autostart: false,
                            running: false,
                            socket: None,
                            root: Some("/old/root".into()),
                            node_id: Some("n-old".into()),
                            name: Some("OldPC".into()),
                            hub_url: Some("https://hub.example".into()),
                            email: None,
                            default_root: Some("/home/u/QSpace".into()),
                        })
                    }
                },
                move || {
                    // Pause deterministically AFTER info_fn() returned, BEFORE shared.lock() write.
                    if hook_calls.fetch_add(1, Ordering::SeqCst) == 0 {
                        let _ = after_info_tx.send(());
                        let _ = proceed_rx.recv();
                    }
                },
                |_payload| {},
                move |view, _prev| {
                    let _ = views_tx.send(view);
                },
            );
        });

        // Wait until info_fn() call 0 has returned and coordinator is right before the shared write.
        after_info_rx
            .recv_timeout(Duration::from_secs(2))
            .expect("after_info_hook must fire after info_fn returns");

        // Logout completes in this exact window.
        coord.on_logged_out();
        assert_eq!(coord.socket(), None);
        assert_eq!(coord.root(), None);

        // Let coordinator resume and attempt to apply call 0's stale Ok(info).
        proceed_tx.send(()).unwrap();

        // Wait until the post-logout info poll runs.
        post_logout_info_rx
            .recv_timeout(Duration::from_secs(2))
            .expect("post-logout info poll must run");

        // Stale paths were never written back and no watcher connected to old_sock.
        assert_eq!(coord.socket(), None);
        assert_eq!(coord.root(), None);
        assert!(
            l_old.accept().is_err(),
            "old_sock must never receive a watcher connection"
        );

        let _ = coord.coord_tx.send(CoordMsg::Shutdown);
        handle.join().unwrap();

        let mut last_view = None;
        while let Ok(v) = views_rx.try_recv() {
            assert_ne!(
                v.line, "Служба не запущена",
                "stale info must never switch tray to 'Служба не запущена'"
            );
            last_view = Some(v);
        }
        let final_view = last_view.expect("expected at least one tray view");
        assert_eq!(final_view.line, "Компьютер не подключён");
        assert_eq!(final_view.pause, PauseItem::Disabled);
        assert!(!final_view.open_folder);
    }

    #[cfg(unix)]
    #[test]
    fn coordinator_logout_then_setup_preserves_new_paths_when_next_info_fails_once() {
        use std::io::{BufRead, BufReader, Write};
        use std::os::unix::net::UnixListener;
        use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
        use tempfile::tempdir;

        let dir = tempdir().unwrap();
        let new_sock = dir.path().join("setup-new.sock");
        let l_new = UnixListener::bind(&new_sock).unwrap();

        let stop_flag = Arc::new(AtomicBool::new(false));
        let stop_flag_srv = Arc::clone(&stop_flag);
        let new_sock_for_poke = new_sock.clone();

        let srv = thread::spawn(move || {
            while !stop_flag_srv.load(Ordering::Acquire) {
                let Ok((mut stream, _)) = l_new.accept() else {
                    break;
                };
                if stop_flag_srv.load(Ordering::Acquire) {
                    break;
                }
                let mut reader = BufReader::new(stream.try_clone().unwrap());
                let mut line = String::new();
                if reader.read_line(&mut line).unwrap_or(0) == 0 {
                    continue;
                }
                let _ = writeln!(stream, r#"{{"ok":true,"subscribed":true,"protocol":1}}"#);
                let _ = writeln!(
                    stream,
                    r#"{{"event":"status","status":{{"paused":false,"root":"/new/root"}}}}"#
                );
                line.clear();
                let _ = reader.read_line(&mut line);
            }
        });

        let (in_call0_tx, in_call0_rx) = mpsc::channel::<()>();
        let (unblock_call0_tx, unblock_call0_rx) = mpsc::channel::<()>();
        let (failed_call1_tx, failed_call1_rx) = mpsc::channel::<()>();
        let (allow_call2_tx, allow_call2_rx) = mpsc::channel::<()>();
        let (events_tx, events_rx) = mpsc::channel::<Value>();

        let shared = Arc::new(Mutex::new(SharedPaths::default()));
        let (coord_tx, coord_rx) = mpsc::channel::<CoordMsg>();
        let (refresh_tx, _refresh_rx) = mpsc::channel::<(PathBuf, RefreshToken)>();

        let coord = AgentCoordinator {
            coord_tx: coord_tx.clone(),
            shared: Arc::clone(&shared),
        };

        let calls = Arc::new(AtomicUsize::new(0));
        let new_sock_str = new_sock.to_string_lossy().into_owned();
        let initial_state = TrayState::default();
        let initial_view = model::derive(&initial_state.as_input(Instant::now()));

        let handle = thread::spawn(move || {
            run_coordinator_loop(
                initial_state,
                initial_view,
                shared,
                coord_tx,
                coord_rx,
                refresh_tx,
                WatchConfig {
                    reconnect_delays: vec![Duration::from_millis(20)],
                    read_timeout: Duration::from_millis(50),
                    snapshot_fallback_timeout: Duration::from_millis(120),
                },
                InfoPollBackoff::new(vec![Duration::from_secs(60)]),
                move || {
                    let n = calls.fetch_add(1, Ordering::SeqCst);
                    match n {
                        0 => {
                            let _ = in_call0_tx.send(());
                            let _ = unblock_call0_rx.recv();
                            Ok(AgentInfo {
                                version: "0.6.0".into(),
                                configured: true,
                                signed_in: true,
                                autostart: false,
                                running: true,
                                socket: Some("/old/stale.sock".into()),
                                root: Some("/old/root".into()),
                                node_id: Some("n-old".into()),
                                name: Some("OldPC".into()),
                                hub_url: Some("https://hub.example".into()),
                                email: Some("old@example.com".into()),
                                default_root: Some("/home/u/QSpace".into()),
                            })
                        }
                        1 => {
                            // First post-logout/setup info fails transiently.
                            let _ = failed_call1_tx.send(());
                            Err(AgentError::new("io_error", "transient failure"))
                        }
                        _ => {
                            let _ = allow_call2_rx.recv();
                            Ok(AgentInfo {
                                version: "0.6.0".into(),
                                configured: true,
                                signed_in: true,
                                autostart: false,
                                running: true,
                                socket: Some(new_sock_str.clone()),
                                root: Some("/new/root".into()),
                                node_id: Some("n-new".into()),
                                name: Some("NewPC".into()),
                                hub_url: Some("https://hub.example".into()),
                                email: Some("new@example.com".into()),
                                default_root: Some("/home/u/QSpace".into()),
                            })
                        }
                    }
                },
                move |payload| {
                    let _ = events_tx.send(payload);
                },
                |_view, _prev| {},
            );
        });

        // Wait until call 0 is mid-flight, then run logout -> setup sequence before LoggedOut drains.
        in_call0_rx
            .recv_timeout(Duration::from_secs(2))
            .expect("call 0 must start");

        coord.on_logged_out();
        coord.update_paths(Some(new_sock.clone()), Some("/new/root".into()));
        coord.refresh_info(true);

        // Release call 0; coordinator processes LoggedOut (must NOT clobber newer paths_gen)
        // and runs call 1 which fails transiently.
        unblock_call0_tx.send(()).unwrap();
        failed_call1_rx
            .recv_timeout(Duration::from_secs(2))
            .expect("call 1 must run and fail transiently");

        // Socket and root from the new setup MUST still be intact after LoggedOut + failed info.
        assert_eq!(coord.socket(), Some(new_sock.clone()));
        assert_eq!(coord.root().as_deref(), Some("/new/root"));

        // Allow call 2 to succeed and verify the watcher connects to the new socket.
        allow_call2_tx.send(()).unwrap();
        let deadline = Instant::now() + Duration::from_secs(2);
        let mut connected = false;
        while Instant::now() < deadline {
            if let Ok(ev) = events_rx.recv_timeout(Duration::from_millis(200))
                && ev["type"] == "connected"
                && ev["status"]["root"] == "/new/root"
            {
                connected = true;
                break;
            }
        }
        assert!(connected, "watcher must connect to new_sock after recovery");
        assert_eq!(coord.socket(), Some(new_sock));
        assert_eq!(coord.root().as_deref(), Some("/new/root"));

        let _ = coord.coord_tx.send(CoordMsg::Shutdown);
        handle.join().unwrap();

        stop_flag.store(true, Ordering::Release);
        let _ = std::os::unix::net::UnixStream::connect(&new_sock_for_poke);
        srv.join().unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn coordinator_update_paths_without_refresh_during_info_retries_and_starts_watcher() {
        use std::io::{BufRead, BufReader, Write};
        use std::os::unix::net::UnixListener;
        use std::sync::atomic::{AtomicUsize, Ordering};
        use tempfile::tempdir;

        let dir = tempdir().unwrap();
        let sock = dir.path().join("retry-watch.sock");
        let listener = UnixListener::bind(&sock).unwrap();

        let srv = thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut reader = BufReader::new(stream.try_clone().unwrap());
            let mut line = String::new();
            reader.read_line(&mut line).unwrap();
            writeln!(stream, r#"{{"ok":true,"subscribed":true,"protocol":1}}"#).unwrap();
            writeln!(
                stream,
                r#"{{"event":"status","status":{{"paused":false,"root":"/home/u/QSpace"}}}}"#
            )
            .unwrap();
            line.clear();
            let _ = reader.read_line(&mut line);
        });

        let (in_call0_tx, in_call0_rx) = mpsc::channel::<()>();
        let (unblock_call0_tx, unblock_call0_rx) = mpsc::channel::<()>();
        let (events_tx, events_rx) = mpsc::channel::<Value>();
        let (views_tx, views_rx) = mpsc::channel::<TrayView>();

        let shared = Arc::new(Mutex::new(SharedPaths::default()));
        let (coord_tx, coord_rx) = mpsc::channel::<CoordMsg>();
        let (refresh_tx, _refresh_rx) = mpsc::channel::<(PathBuf, RefreshToken)>();

        let coord = AgentCoordinator {
            coord_tx: coord_tx.clone(),
            shared: Arc::clone(&shared),
        };

        let calls = Arc::new(AtomicUsize::new(0));
        let sock_str = sock.to_string_lossy().into_owned();
        let initial_state = TrayState::default();
        let initial_view = model::derive(&initial_state.as_input(Instant::now()));

        let handle = thread::spawn(move || {
            run_coordinator_loop(
                initial_state,
                initial_view,
                shared,
                coord_tx,
                coord_rx,
                refresh_tx,
                WatchConfig {
                    reconnect_delays: vec![Duration::from_millis(20)],
                    read_timeout: Duration::from_millis(50),
                    snapshot_fallback_timeout: Duration::from_millis(120),
                },
                InfoPollBackoff::new(vec![Duration::from_millis(20)]),
                move || {
                    if calls.fetch_add(1, Ordering::SeqCst) == 0 {
                        let _ = in_call0_tx.send(());
                        let _ = unblock_call0_rx.recv();
                    }
                    Ok(AgentInfo {
                        version: "0.6.0".into(),
                        configured: true,
                        signed_in: true,
                        autostart: false,
                        running: true,
                        socket: Some(sock_str.clone()),
                        root: Some("/home/u/QSpace".into()),
                        node_id: Some("n1".into()),
                        name: Some("PC".into()),
                        hub_url: Some("https://hub.example".into()),
                        email: Some("u@example.com".into()),
                        default_root: Some("/home/u/QSpace".into()),
                    })
                },
                move |payload| {
                    let _ = events_tx.send(payload);
                },
                move |view, _prev| {
                    let _ = views_tx.send(view);
                },
            );
        });

        // Wait until call 0 is mid-flight, then call update_paths WITHOUT refresh_info.
        in_call0_rx
            .recv_timeout(Duration::from_secs(2))
            .expect("call 0 must start");
        coord.update_paths(Some(sock.clone()), Some("/home/u/QSpace".into()));
        unblock_call0_tx.send(()).unwrap();

        // Call 0 is dropped as stale, but the scheduled retry poll must start the watcher.
        let ev = events_rx
            .recv_timeout(Duration::from_secs(2))
            .expect("watcher must connect after retry poll");
        assert_eq!(ev["type"], "connected");

        let deadline = Instant::now() + Duration::from_secs(2);
        let mut saw_synced = false;
        while Instant::now() < deadline {
            if let Ok(v) = views_rx.recv_timeout(Duration::from_millis(200))
                && v.line == "Синхронизировано"
            {
                saw_synced = true;
                break;
            }
        }
        assert!(saw_synced, "tray must reach 'Синхронизировано'");

        let _ = coord.coord_tx.send(CoordMsg::Shutdown);
        handle.join().unwrap();
        srv.join().unwrap();
    }
}
