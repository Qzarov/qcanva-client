fn main() {
    let attributes =
        tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(&[
            "desktop_info",
            "desktop_setup",
            "desktop_service",
            "desktop_request",
            "desktop_pick_folder",
            "desktop_open_folder",
            "desktop_autostart_get",
            "desktop_autostart_set",
        ]));
    tauri_build::try_build(attributes).expect("failed to run tauri-build");
}
