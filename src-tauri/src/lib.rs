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
            if !window::has_hidden_arg(&args) {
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
            let tray_setup = tray::setup(app.handle())?;
            app.manage(tray_setup.coordinator);
            app.manage(commands::CommandState::default());

            if window::should_open_window_on_start(hidden, tray_setup.tray_available) {
                window::open_main_window_in_setup(app)?;
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Q Space desktop application");

    app.run(|_app_handle, event| {
        if let tauri::RunEvent::ExitRequested { api, code, .. } = event
            && code.is_none()
        {
            api.prevent_exit();
        }
    });
}
