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
            "desktop_disk",
            "desktop_resume_confirmed",
            "desktop_restore_missing",
            "desktop_logout",
        ]));
    tauri_build::try_build(attributes).expect("failed to run tauri-build");
}
