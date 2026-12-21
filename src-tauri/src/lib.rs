pub mod agent;
pub mod commands;
pub mod tray;
pub mod window;

use tauri::Manager;

pub fn open_main_window(app: &tauri::AppHandle) {
    window::open_main_window(app);
}

pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            let quitting = app
                .try_state::<commands::CommandState>()
                .is_some_and(|s| s.is_quit_requested());
            if !quitting && !window::has_hidden_arg(&args) {
                open_main_window(app);
            }
        }))
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--hidden"]),
        ))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            commands::desktop_info,
            commands::desktop_setup,
            commands::desktop_service,
            commands::desktop_request,
            commands::desktop_pick_folder,
            commands::desktop_open_folder,
            commands::desktop_autostart_get,
            commands::desktop_autostart_set,
        ])
        .setup(|app| {
            let hidden = window::has_hidden_arg(std::env::args());
            let command_state = commands::CommandState::default();
            let tray_setup = tray::setup(app.handle(), command_state.clone())?;
            let host_state = tray_setup.host_state.clone();
            app.manage(tray_setup.coordinator);
            app.manage(tray_setup.host_state);
            app.manage(command_state.clone());

            match tray::host::plan_startup_window(
                hidden,
                host_state.icon_built(),
                host_state.host_registered(),
            ) {
                tray::host::StartupWindowPlan::OpenNow => {
                    window::open_main_window_in_setup(app)?;
                }
                tray::host::StartupWindowPlan::StayHidden => {}
                tray::host::StartupWindowPlan::WaitForHostThenFallback => {
                    let app_handle = app.handle().clone();
                    let _ = std::thread::Builder::new()
                        .name("qspace-tray-host-wait".into())
                        .spawn(move || {
                            let found = tray::host::wait_for_tray_host(
                                tray::host::TRAY_HOST_WAIT_TIMEOUT,
                                tray::host::TRAY_HOST_WAIT_INTERVAL,
                                || {
                                    if command_state.is_quit_requested()
                                        || app_handle
                                            .get_webview_window(window::MAIN_WINDOW_LABEL)
                                            .is_some()
                                    {
                                        return true;
                                    }
                                    let present =
                                        tray::host::query_status_notifier_host_on_session_bus();
                                    if present {
                                        host_state.set_host_registered(true);
                                    }
                                    present
                                },
                                std::thread::sleep,
                            );
                            if !found
                                && !command_state.is_quit_requested()
                                && app_handle
                                    .get_webview_window(window::MAIN_WINDOW_LABEL)
                                    .is_none()
                            {
                                eprintln!(
                                    "qspace-desktop: no StatusNotifier host after 30s; opening main window"
                                );
                                window::open_main_window(&app_handle);
                            }
                        });
                }
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Q Space desktop application");

    app.run(|app_handle, event| match event {
        tauri::RunEvent::ExitRequested { api, code, .. } if code.is_none() => {
            let tray_available = app_handle
                .try_state::<tray::host::TrayHostState>()
                .is_some_and(|h| h.is_tray_available());
            let decision = app_handle
                .try_state::<commands::CommandState>()
                .map(|s| s.on_last_window_closed(tray_available))
                .unwrap_or(if tray_available {
                    commands::WindowCloseDecision::KeepInTray
                } else {
                    commands::WindowCloseDecision::ExitNow
                });
            match decision {
                commands::WindowCloseDecision::KeepInTray => {
                    api.prevent_exit();
                }
                commands::WindowCloseDecision::WaitForSetupThenExit => {
                    api.prevent_exit();
                    if let Some(coord) = app_handle.try_state::<tray::AgentCoordinator>() {
                        coord.set_finishing_setup();
                    }
                    let _ = std::thread::Builder::new()
                        .name("qspace-kill-cli".into())
                        .spawn(agent::cli::kill_and_wait_killable_children);
                }
                commands::WindowCloseDecision::ExitNow => {
                    agent::cli::kill_and_wait_killable_children();
                }
            }
        }
        tauri::RunEvent::Exit => {
            agent::cli::kill_and_wait_killable_children();
        }
        _ => {}
    });
}
