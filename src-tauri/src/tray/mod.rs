pub mod model;

use std::path::PathBuf;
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
use model::{PauseItem, THROTTLE_INTERVAL, TrayIcon, TrayState, TrayThrottler, TrayView};

const TRAY_ID: &str = "qspace-tray";
const ID_STATUS: &str = "tray_status";
const ID_OPEN_APP: &str = "tray_open_app";
const ID_OPEN_FOLDER: &str = "tray_open_folder";
const ID_PAUSE: &str = "tray_pause";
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

fn pause_item_spec(pause: PauseItem) -> (&'static str, bool) {
    match pause {
        PauseItem::Pause => ("Пауза", true),
        PauseItem::Resume => ("Продолжить", true),
        PauseItem::StartService => ("Запустить службу", true),
        PauseItem::Disabled => ("Пауза", false),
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
    let (pause_label, pause_enabled) = pause_item_spec(view.pause);
    let pause_item = MenuItem::with_id(app, ID_PAUSE, pause_label, pause_enabled, None::<&str>)?;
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
struct SharedActionState {
    pause: Option<PauseItem>,
    root: Option<String>,
    socket: Option<PathBuf>,
}

enum CoordMsg {
    Watch(WatchEvent),
    StatusSnapshot(Value),
    ActionError(String),
    ActionOk,
}

pub fn setup(app: &AppHandle<Wry>) -> tauri::Result<()> {
    let initial_state = TrayState::default();
    let initial_view = model::derive(&initial_state.as_input(Instant::now()));

    let shared = Arc::new(Mutex::new(SharedActionState {
        pause: Some(initial_view.pause),
        root: None,
        socket: None,
    }));

    let (tx, rx) = mpsc::channel::<CoordMsg>();

    let menu = build_menu(app, &initial_view)?;
    let icon = load_icon(initial_view.icon)?;

    let shared_for_menu = Arc::clone(&shared);
    let tx_for_menu = tx.clone();

    TrayIconBuilder::with_id(TRAY_ID)
        .icon(icon)
        .menu(&menu)
        .show_menu_on_left_click(true)
        .on_menu_event(move |app, event| {
            handle_menu_event(app, event.id().as_ref(), &shared_for_menu, &tx_for_menu);
        })
        .build(app)?;

    let app_handle = app.clone();
    thread::Builder::new()
        .name("qspace-tray-coordinator".into())
        .spawn(move || {
            run_coordinator(app_handle, initial_state, initial_view, shared, tx, rx);
        })
        .map_err(tauri::Error::Io)?;

    Ok(())
}

fn handle_menu_event(
    app: &AppHandle<Wry>,
    id: &str,
    shared: &Arc<Mutex<SharedActionState>>,
    tx: &mpsc::Sender<CoordMsg>,
) {
    match id {
        ID_OPEN_APP => {
            crate::open_main_window(app);
        }
        ID_OPEN_FOLDER => {
            let root = shared.lock().ok().and_then(|s| s.root.clone());
            if let Some(path) = root {
                let app_handle = app.clone();
                thread::spawn(move || {
                    if let Err(err) = app_handle.opener().open_path(path, None::<&str>) {
                        eprintln!("qspace-desktop: failed to open folder: {err}");
                    }
                });
            }
        }
        ID_PAUSE => {
            let (pause, socket) = shared
                .lock()
                .map(|s| (s.pause.unwrap_or(PauseItem::Disabled), s.socket.clone()))
                .unwrap_or((PauseItem::Disabled, None));

            let tx = tx.clone();
            match pause {
                PauseItem::Pause => {
                    if let Some(sock) = socket {
                        thread::spawn(move || {
                            match client::request(&sock, &json!({ "cmd": "pause" })) {
                                Ok(_) => {
                                    let _ = tx.send(CoordMsg::ActionOk);
                                }
                                Err(err) => {
                                    let _ = tx.send(CoordMsg::ActionError(err.message));
                                }
                            }
                        });
                    }
                }
                PauseItem::Resume => {
                    if let Some(sock) = socket {
                        thread::spawn(move || {
                            match client::request(&sock, &json!({ "cmd": "resume" })) {
                                Ok(_) => {
                                    let _ = tx.send(CoordMsg::ActionOk);
                                }
                                Err(err) => {
                                    let _ = tx.send(CoordMsg::ActionError(err.message));
                                }
                            }
                        });
                    }
                }
                PauseItem::StartService => {
                    thread::spawn(move || match cli::service(ServiceAction::Start) {
                        Ok(_) => {
                            let _ = tx.send(CoordMsg::ActionOk);
                        }
                        Err(err) => {
                            let _ = tx.send(CoordMsg::ActionError(err.message));
                        }
                    });
                }
                PauseItem::Disabled => {}
            }
        }
        ID_QUIT => {
            app.exit(0);
        }
        _ => {}
    }
}

fn spawn_status_refresh(sock: PathBuf, in_flight: Arc<AtomicBool>, tx: mpsc::Sender<CoordMsg>) {
    if in_flight
        .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
        .is_err()
    {
        return;
    }
    thread::spawn(move || {
        if let Ok(reply) = client::request(&sock, &json!({ "cmd": "status" })) {
            let _ = tx.send(CoordMsg::StatusSnapshot(reply));
        }
        in_flight.store(false, Ordering::Release);
    });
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
    shared: Arc<Mutex<SharedActionState>>,
    tx: mpsc::Sender<CoordMsg>,
    rx: mpsc::Receiver<CoordMsg>,
) {
    let start = Instant::now();
    let mut throttler = TrayThrottler::new(THROTTLE_INTERVAL);
    let _ = throttler.push(initial_view.clone(), start);
    let mut last_applied_icon = Some(initial_view.icon);

    let mut socket: Option<PathBuf> = None;
    let mut _watch_handle: Option<WatchHandle> = None;
    let mut next_info_poll: Option<Instant> = Some(start);
    let status_refresh_in_flight = Arc::new(AtomicBool::new(false));

    loop {
        let now = Instant::now();

        if _watch_handle.is_none() && next_info_poll.is_some_and(|due| now >= due) {
            match cli::info() {
                Ok(info) => {
                    state.configured = info.configured;
                    if let Some(root) = info.root.filter(|r| !r.is_empty()) {
                        state.root = Some(root);
                    }
                    if info.configured
                        && let Some(sock_str) = info.socket.filter(|s| !s.is_empty())
                    {
                        let sock_path = PathBuf::from(sock_str);
                        socket = Some(sock_path.clone());
                        if let Ok(mut guard) = shared.lock() {
                            guard.socket = Some(sock_path.clone());
                        }
                        let tx_watch = tx.clone();
                        _watch_handle = Some(client::watch(sock_path, move |ev| {
                            let _ = tx_watch.send(CoordMsg::Watch(ev));
                        }));
                        next_info_poll = None;
                    } else {
                        next_info_poll = Some(Instant::now() + INFO_POLL_INTERVAL);
                    }
                }
                Err(_) => {
                    state.configured = false;
                    next_info_poll = Some(Instant::now() + INFO_POLL_INTERVAL);
                }
            }
        }

        let now = Instant::now();
        let view = model::derive(&state.as_input(now));
        if let Ok(mut guard) = shared.lock() {
            guard.pause = Some(view.pause);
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
            next_info_poll,
        ]
        .into_iter()
        .flatten()
        .min();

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
            CoordMsg::Watch(WatchEvent::Connected(snapshot)) => {
                state.service_running = true;
                state.action_error = None;
                state.apply_snapshot(&snapshot, now);
            }
            CoordMsg::Watch(WatchEvent::Event(val)) => {
                let needs_refresh = state.apply_event(&val, now);
                if needs_refresh && let Some(ref sock) = socket {
                    spawn_status_refresh(
                        sock.clone(),
                        Arc::clone(&status_refresh_in_flight),
                        tx.clone(),
                    );
                }
            }
            CoordMsg::Watch(WatchEvent::Disconnected) => {
                state.service_running = false;
                state.status.running_cycle = false;
                state.running_cycle_since = None;
            }
            CoordMsg::StatusSnapshot(val) => {
                if state.service_running {
                    state.apply_snapshot(&val, now);
                }
            }
            CoordMsg::ActionError(err) => {
                state.action_error = Some(err);
            }
            CoordMsg::ActionOk => {
                state.action_error = None;
                if state.service_running {
                    if let Some(ref sock) = socket {
                        spawn_status_refresh(
                            sock.clone(),
                            Arc::clone(&status_refresh_in_flight),
                            tx.clone(),
                        );
                    }
                } else if let Some(ref sock) = socket {
                    // Restart watch immediately so backoff sleep does not delay reconnecting
                    // right after "Запустить службу" succeeds.
                    _watch_handle = None;
                    let tx_watch = tx.clone();
                    _watch_handle = Some(client::watch(sock.clone(), move |ev| {
                        let _ = tx_watch.send(CoordMsg::Watch(ev));
                    }));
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
    fn pause_item_spec_matches_brief_labels() {
        assert_eq!(pause_item_spec(PauseItem::Pause), ("Пауза", true));
        assert_eq!(pause_item_spec(PauseItem::Resume), ("Продолжить", true));
        assert_eq!(
            pause_item_spec(PauseItem::StartService),
            ("Запустить службу", true)
        );
        assert_eq!(pause_item_spec(PauseItem::Disabled), ("Пауза", false));
    }
}
