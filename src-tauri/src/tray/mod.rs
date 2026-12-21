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
use tauri::{AppHandle, Wry};
use tauri_plugin_opener::OpenerExt;

use crate::agent::cli::{self, ServiceAction};
use crate::agent::client::{self, WatchEvent, WatchHandle};
use model::{
    PauseItem, RefreshToken, StatusRefreshCoordinator, THROTTLE_INTERVAL, TrayIcon, TrayState,
    TrayThrottler, TrayView, WatchGate,
};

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
}

struct BusyGuard(Arc<AtomicBool>);

impl Drop for BusyGuard {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}

#[derive(Debug, PartialEq)]
enum ResumeOutcome {
    Resumed,
    BlockedByGuard(Value),
    Error(String),
}

/// Checks a fresh `status` before sending `resume` so a stale click on «Продолжить»
/// can never accept a guard stop without the user inspecting it.
fn safe_resume(sock: &Path) -> ResumeOutcome {
    let status = match client::request(sock, &json!({ "cmd": "status" })) {
        Ok(val) => val,
        Err(err) => return ResumeOutcome::Error(err.message),
    };

    if !model::is_safe_to_resume(&status) {
        return ResumeOutcome::BlockedByGuard(status);
    }

    match client::request(sock, &json!({ "cmd": "resume" })) {
        Ok(_) => ResumeOutcome::Resumed,
        Err(err) => ResumeOutcome::Error(err.message),
    }
}

pub fn setup(app: &AppHandle<Wry>) -> tauri::Result<()> {
    let initial_state = TrayState::default();
    let initial_view = model::derive(&initial_state.as_input(Instant::now()));

    let menu = build_menu(app, &initial_view)?;
    let icon = load_icon(initial_view.icon)?;

    let shared = Arc::new(Mutex::new(SharedPaths::default()));
    let action_busy = Arc::new(AtomicBool::new(false));

    let (coord_tx, coord_rx) = mpsc::channel::<CoordMsg>();
    let (action_tx, action_rx) = mpsc::channel::<WorkerAction>();
    let (refresh_tx, refresh_rx) = mpsc::channel::<(PathBuf, RefreshToken)>();
    let (start_tx, start_rx) = mpsc::channel::<()>();

    // Spawn all three worker threads before building the tray icon so a failure
    // leaves no visible tray icon behind and dropping the senders stops all threads.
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
                    WorkerAction::Resume(sock) => match safe_resume(&sock) {
                        ResumeOutcome::Resumed => {
                            let _ = coord_tx_for_worker.send(CoordMsg::RpcOk);
                        }
                        ResumeOutcome::BlockedByGuard(status) => {
                            let _ = coord_tx_for_worker.send(CoordMsg::FreshStatus(status));
                        }
                        ResumeOutcome::Error(msg) => {
                            let _ = coord_tx_for_worker.send(CoordMsg::RpcError(msg));
                        }
                    },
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

    let app_handle = app.clone();
    let shared_for_coord = Arc::clone(&shared);
    let coord_tx_for_coord = coord_tx.clone();
    thread::Builder::new()
        .name("qspace-tray-coordinator".into())
        .spawn(move || {
            if start_rx.recv().is_err() {
                return;
            }
            run_coordinator(
                app_handle,
                initial_state,
                initial_view,
                shared_for_coord,
                coord_tx_for_coord,
                coord_rx,
                refresh_tx,
            );
        })
        .map_err(tauri::Error::Io)?;

    let shared_for_menu = Arc::clone(&shared);
    let busy_for_menu = Arc::clone(&action_busy);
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
                &coord_tx,
            );
        })
        .build(app)?;

    let _ = start_tx.send(());
    Ok(())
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

fn run_coordinator(
    app: AppHandle<Wry>,
    mut state: TrayState,
    initial_view: TrayView,
    shared: Arc<Mutex<SharedPaths>>,
    tx: mpsc::Sender<CoordMsg>,
    rx: mpsc::Receiver<CoordMsg>,
    refresh_tx: mpsc::Sender<(PathBuf, RefreshToken)>,
) {
    let start = Instant::now();
    let mut throttler = TrayThrottler::new(THROTTLE_INTERVAL);
    let _ = throttler.push(initial_view.clone(), start);
    let mut last_applied_icon = Some(initial_view.icon);
    let mut refresh = StatusRefreshCoordinator::new();
    let mut watch_gate = WatchGate::new();

    let mut socket: Option<PathBuf> = None;
    let mut watch_handle: Option<WatchHandle> = None;
    let mut next_info_poll: Option<Instant> = Some(start);
    let mut restart_watch_on_same_socket = false;

    loop {
        let now = Instant::now();

        if !state.service_running && next_info_poll.is_some_and(|due| now >= due) {
            match cli::info() {
                Ok(info) if !info.configured => {
                    watch_gate.drop_watcher();
                    watch_handle = None;
                    socket = None;
                    state.on_unconfigured();
                    refresh.on_watcher_reset();
                    if let Ok(mut guard) = shared.lock() {
                        guard.socket = None;
                        guard.root = None;
                    }
                    next_info_poll = Some(Instant::now() + INFO_POLL_INTERVAL);
                }
                Ok(info) => {
                    state.configured = true;
                    state.root = info.root.filter(|r| !r.is_empty());
                    let new_sock = info.socket.filter(|s| !s.is_empty()).map(PathBuf::from);
                    let socket_changed = new_sock != socket;
                    if socket_changed || watch_handle.is_none() || restart_watch_on_same_socket {
                        watch_gate.drop_watcher();
                        watch_handle = None;
                        refresh.on_watcher_reset();
                        socket = new_sock.clone();
                        if let Ok(mut guard) = shared.lock() {
                            guard.socket = new_sock.clone();
                        }
                        if let Some(sock_path) = new_sock {
                            let watch_id = watch_gate.start_watcher();
                            let tx_watch = tx.clone();
                            watch_handle = Some(client::watch(sock_path, move |event| {
                                let _ = tx_watch.send(CoordMsg::Watch { watch_id, event });
                            }));
                        }
                    }
                    next_info_poll = Some(Instant::now() + INFO_POLL_INTERVAL);
                }
                Err(_) => {
                    if !state.configured {
                        watch_gate.drop_watcher();
                        watch_handle = None;
                        refresh.on_watcher_reset();
                        socket = None;
                    }
                    next_info_poll = Some(Instant::now() + INFO_POLL_INTERVAL);
                }
            }
            restart_watch_on_same_socket = false;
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
            apply_view_on_main_thread(&app, emitted, prev_icon);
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
                match event {
                    WatchEvent::Connected(snapshot) => {
                        state.service_running = true;
                        state.start_service_error = None;
                        state.apply_snapshot(&snapshot, now);
                        refresh.on_connected(now);
                        next_info_poll = None;
                    }
                    WatchEvent::Event(val) => {
                        let kind = state.apply_event(&val, now);
                        let next_token = refresh.on_event(kind, now);
                        dispatch_refresh(&refresh_tx, &socket, next_token);
                    }
                    WatchEvent::Disconnected => {
                        state.on_disconnected();
                        refresh.on_disconnected();
                        next_info_poll = Some(Instant::now() + INFO_POLL_INTERVAL);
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
                    restart_watch_on_same_socket = true;
                    next_info_poll = Some(Instant::now());
                }
            }
            CoordMsg::StartServiceError(err) => {
                if !state.service_running {
                    state.start_service_error = Some(err);
                }
            }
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

        let outcome = safe_resume(&sock_guard);
        match outcome {
            ResumeOutcome::BlockedByGuard(val) => {
                assert_eq!(val["reason"], "mass deletion guard: 50 files");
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

        assert_eq!(safe_resume(&sock_user), ResumeOutcome::Resumed);
        srv.join().unwrap();
    }
}
