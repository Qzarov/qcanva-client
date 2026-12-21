pub mod agent;
pub mod tray;

pub fn open_main_window(_app: &tauri::AppHandle) {
    eprintln!("qspace-desktop: open_main_window (stub)");
}

pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|_app, _args, _cwd| {}))
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--hidden"]),
        ))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            if let Err(err) = tray::setup(app.handle()) {
                eprintln!("qspace-desktop: tray unavailable: {err}");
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
