use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::thread;

use tauri::webview::{DownloadEvent, NewWindowResponse};
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, Wry};
use tauri_plugin_opener::OpenerExt;

pub const MAIN_WINDOW_LABEL: &str = "main";
pub const MAIN_WINDOW_TITLE: &str = "Q Space";
pub const MAIN_WINDOW_WIDTH: f64 = 1200.0;
pub const MAIN_WINDOW_HEIGHT: f64 = 800.0;
pub const MAIN_WINDOW_MIN_WIDTH: f64 = 720.0;
pub const MAIN_WINDOW_MIN_HEIGHT: f64 = 480.0;

static WINDOW_OPEN_LOCK: Mutex<()> = Mutex::new(());

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NavigationFrame {
    MainFrame,
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NavigationAction {
    Allow,
    DenyAndOpenExternal,
    DenySilently,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NewWindowAction {
    NavigateMain,
    OpenExternal,
    DenySilently,
}

fn has_no_userinfo(url: &Url) -> bool {
    url.username().is_empty() && url.password().is_none()
}

fn is_app_origin_with_flags(url: &Url, dev_build: bool, windows: bool) -> bool {
    if !has_no_userinfo(url) {
        return false;
    }
    if url.scheme() == "tauri" && url.host_str() == Some("localhost") && url.port().is_none() {
        return true;
    }
    if windows
        && matches!(url.scheme(), "http" | "https")
        && url.host_str() == Some("tauri.localhost")
        && url.port().is_none()
    {
        return true;
    }
    if dev_build
        && url.scheme() == "http"
        && url.host_str() == Some("localhost")
        && url.port() == Some(5173)
    {
        return true;
    }
    false
}

pub fn is_internal(url: &Url) -> bool {
    is_internal_with_flags(url, cfg!(dev), cfg!(windows))
}

pub fn is_internal_with_flags(url: &Url, dev_build: bool, windows: bool) -> bool {
    if is_app_origin_with_flags(url, dev_build, windows) {
        return true;
    }
    if url.scheme() == "about" && matches!(url.path(), "blank" | "srcdoc") {
        return true;
    }
    if url.scheme() == "blob"
        && let Ok(inner) = Url::parse(url.path())
    {
        return is_app_origin_with_flags(&inner, dev_build, windows);
    }
    false
}

pub fn is_external_openable(url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https" | "mailto" | "tel")
}

pub fn decide_navigation(url: &Url, frame: NavigationFrame) -> NavigationAction {
    decide_navigation_with_flags(url, frame, cfg!(dev), cfg!(windows))
}

pub fn decide_navigation_with_flags(
    url: &Url,
    frame: NavigationFrame,
    dev_build: bool,
    windows: bool,
) -> NavigationAction {
    if is_internal_with_flags(url, dev_build, windows) {
        return NavigationAction::Allow;
    }
    if frame == NavigationFrame::MainFrame && is_external_openable(url) {
        return NavigationAction::DenyAndOpenExternal;
    }
    NavigationAction::DenySilently
}

pub fn decide_new_window(url: &Url) -> NewWindowAction {
    decide_new_window_with_flags(url, cfg!(dev), cfg!(windows))
}

pub fn decide_new_window_with_flags(url: &Url, dev_build: bool, windows: bool) -> NewWindowAction {
    if is_app_origin_with_flags(url, dev_build, windows) {
        return NewWindowAction::NavigateMain;
    }
    if is_external_openable(url) {
        return NewWindowAction::OpenExternal;
    }
    NewWindowAction::DenySilently
}

const MAX_DOWNLOAD_NAME_BYTES: usize = 200;

fn truncate_utf8_bytes(s: &str, max_bytes: usize) -> &str {
    if s.len() <= max_bytes {
        return s;
    }
    let mut end = max_bytes;
    while end > 0 && !s.is_char_boundary(end) {
        end -= 1;
    }
    &s[..end]
}

pub fn sanitize_download_name(suggested_name: &str) -> String {
    let last_segment = suggested_name.rsplit(['/', '\\']).next().unwrap_or("");
    let cleaned: String = last_segment.chars().filter(|c| !c.is_control()).collect();
    let trimmed = cleaned
        .trim()
        .trim_start_matches(|c: char| c == '.' || c.is_whitespace())
        .trim_end();

    if trimmed.is_empty() || trimmed == "." || trimmed == ".." {
        return "download".to_string();
    }

    if trimmed.len() <= MAX_DOWNLOAD_NAME_BYTES {
        return trimmed.to_string();
    }

    let truncated = if let Some((stem, ext)) = trimmed.rsplit_once('.')
        && !stem.is_empty()
        && !ext.is_empty()
        && ext.len() + 1 < MAX_DOWNLOAD_NAME_BYTES
    {
        let max_stem = MAX_DOWNLOAD_NAME_BYTES - (ext.len() + 1);
        let cut_stem = truncate_utf8_bytes(stem, max_stem).trim_end();
        if cut_stem.is_empty() {
            truncate_utf8_bytes(trimmed, MAX_DOWNLOAD_NAME_BYTES)
                .trim_end()
                .to_string()
        } else {
            format!("{cut_stem}.{ext}")
        }
    } else {
        truncate_utf8_bytes(trimmed, MAX_DOWNLOAD_NAME_BYTES)
            .trim_end()
            .to_string()
    };

    let final_name = truncated
        .trim_start_matches(|c: char| c == '.' || c.is_whitespace())
        .trim_end();
    if final_name.is_empty() || final_name == "." || final_name == ".." {
        "download".to_string()
    } else {
        final_name.to_string()
    }
}

pub fn prepare_download_destination(
    download_dir: Option<PathBuf>,
    destination: &mut PathBuf,
) -> bool {
    let Some(dir) = download_dir.filter(|d| d.is_absolute()) else {
        return false;
    };
    let suggested_name = destination
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    if std::fs::create_dir_all(&dir).is_err() {
        return false;
    }
    *destination = unique_download_path(&dir, &suggested_name);
    true
}

pub fn unique_download_path(dir: &Path, suggested_name: &str) -> PathBuf {
    let raw_name = sanitize_download_name(suggested_name);

    let candidate = dir.join(&raw_name);
    if candidate.symlink_metadata().is_err() {
        return candidate;
    }

    let name_path = Path::new(&raw_name);
    let stem = name_path
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| raw_name.clone());
    let ext = name_path
        .extension()
        .map(|e| format!(".{}", e.to_string_lossy()))
        .unwrap_or_default();

    let mut counter: u64 = 2;
    loop {
        let next = dir.join(format!("{stem} ({counter}){ext}"));
        if next.symlink_metadata().is_err() {
            return next;
        }
        counter += 1;
    }
}

pub fn has_hidden_arg<I, S>(args: I) -> bool
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    args.into_iter()
        .skip(1)
        .any(|arg| arg.as_ref() == "--hidden")
}

pub fn should_open_window_on_start(hidden: bool, tray_available: bool) -> bool {
    !hidden || !tray_available
}

fn focus_window(win: &WebviewWindow<Wry>) {
    let _ = win.unminimize();
    let _ = win.show();
    let _ = win.set_focus();
}

fn build_main_window<M: Manager<Wry>>(
    manager: &M,
    app_handle: &AppHandle<Wry>,
) -> tauri::Result<WebviewWindow<Wry>> {
    let app_for_nav = app_handle.clone();
    let app_for_new_win = app_handle.clone();
    let app_for_download = app_handle.clone();

    let mut builder = WebviewWindowBuilder::new(
        manager,
        MAIN_WINDOW_LABEL,
        WebviewUrl::App("index.html".into()),
    )
    .title(MAIN_WINDOW_TITLE)
    .inner_size(MAIN_WINDOW_WIDTH, MAIN_WINDOW_HEIGHT)
    .min_inner_size(MAIN_WINDOW_MIN_WIDTH, MAIN_WINDOW_MIN_HEIGHT)
    .on_navigation(move |url| {
        // On Linux (WebKitGTK / wry), `on_navigation` fires for both main-frame and
        // sub-frame navigations without exposing which frame initiated the load.
        // Treat the frame as Unknown so external iframes/embeds cannot pop up the
        // system browser; external navigations are denied silently here while
        // explicit `target=_blank` / `window.open` goes through `on_new_window`.
        match decide_navigation(url, NavigationFrame::Unknown) {
            NavigationAction::Allow => true,
            NavigationAction::DenyAndOpenExternal => {
                if let Err(err) = app_for_nav.opener().open_url(url.as_str(), None::<&str>) {
                    eprintln!("qspace-desktop: failed to open external url: {err}");
                }
                false
            }
            NavigationAction::DenySilently => false,
        }
    })
    .on_new_window(move |url, _features| {
        match decide_new_window(&url) {
            NewWindowAction::NavigateMain => {
                if let Some(win) = app_for_new_win.get_webview_window(MAIN_WINDOW_LABEL) {
                    let _ = win.navigate(url);
                }
            }
            NewWindowAction::OpenExternal => {
                if let Err(err) = app_for_new_win
                    .opener()
                    .open_url(url.as_str(), None::<&str>)
                {
                    eprintln!("qspace-desktop: failed to open external url: {err}");
                }
            }
            NewWindowAction::DenySilently => {}
        }
        NewWindowResponse::Deny
    })
    .on_download(move |_webview, event| {
        if let DownloadEvent::Requested { destination, .. } = event {
            return prepare_download_destination(
                app_for_download.path().download_dir().ok(),
                destination,
            );
        }
        true
    });

    if let Some(icon) = app_handle.default_window_icon() {
        builder = builder.icon(icon.to_owned())?;
    }

    builder.build()
}

fn notify_window_opened(app: &AppHandle<Wry>) {
    if let Some(host) = app.try_state::<crate::tray::host::TrayHostState>() {
        host.refresh_async();
    }
    if let Some(coord) = app.try_state::<crate::tray::AgentCoordinator>() {
        coord.note_activity();
    }
}

/// Opens the main window synchronously during `tauri::Builder::setup` where `&tauri::App`
/// owns the event loop directly (avoiding `WryHandle::create_window`'s blocking dispatch).
pub fn open_main_window_in_setup(app: &tauri::App<Wry>) -> tauri::Result<()> {
    notify_window_opened(app.handle());
    let _guard = WINDOW_OPEN_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(win) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        focus_window(&win);
        return Ok(());
    }
    build_main_window(app, app.handle())?;
    Ok(())
}

/// Opens or focuses the main window from any thread (tray menu on the main thread or
/// single-instance D-Bus worker thread). Creating a new window through `AppHandle`
/// blocks on the event loop, so creation is dispatched off the caller's thread and
/// serialized via `WINDOW_OPEN_LOCK`.
pub fn open_main_window(app: &AppHandle<Wry>) {
    notify_window_opened(app);
    if let Some(win) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        focus_window(&win);
        return;
    }

    let handle = app.clone();
    let _ = thread::Builder::new()
        .name("qspace-open-window".into())
        .spawn(move || {
            let _guard = WINDOW_OPEN_LOCK.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(win) = handle.get_webview_window(MAIN_WINDOW_LABEL) {
                focus_window(&win);
                return;
            }
            if let Err(err) = build_main_window(&handle, &handle) {
                eprintln!("qspace-desktop: failed to open main window: {err}");
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::tempdir;

    fn parse(s: &str) -> Url {
        Url::parse(s).unwrap()
    }

    #[test]
    fn is_internal_accepts_app_origin_about_and_app_blobs_only() {
        // Production Linux (dev=false, windows=false)
        assert!(is_internal_with_flags(
            &parse("tauri://localhost"),
            false,
            false
        ));
        assert!(is_internal_with_flags(
            &parse("tauri://localhost/home?tab=1#top"),
            false,
            false
        ));
        assert!(is_internal_with_flags(&parse("about:blank"), false, false));
        assert!(is_internal_with_flags(&parse("about:srcdoc"), false, false));
        assert!(is_internal_with_flags(
            &parse("blob:tauri://localhost/550e8400-e29b-41d4-a716-446655440000"),
            false,
            false
        ));

        // Rejected in production Linux
        assert!(!is_internal_with_flags(
            &parse("tauri://evil.example/home"),
            false,
            false
        ));
        assert!(!is_internal_with_flags(
            &parse("tauri://localhost:1234/home"),
            false,
            false
        ));
        assert!(!is_internal_with_flags(
            &parse("http://localhost:5173/home"),
            false,
            false
        ));
        assert!(!is_internal_with_flags(
            &parse("blob:http://localhost:5173/uuid"),
            false,
            false
        ));
        assert!(!is_internal_with_flags(
            &parse("http://tauri.localhost/home"),
            false,
            false
        ));
        assert!(!is_internal_with_flags(
            &parse("https://tauri.localhost/home"),
            false,
            false
        ));
        assert!(!is_internal_with_flags(
            &parse("about:config"),
            false,
            false
        ));
        assert!(!is_internal_with_flags(
            &parse("blob:https://evil.example/uuid"),
            false,
            false
        ));
        assert!(!is_internal_with_flags(
            &parse("blob:null/uuid"),
            false,
            false
        ));
        assert!(!is_internal_with_flags(
            &parse("blob:about:blank"),
            false,
            false
        ));
        assert!(!is_internal_with_flags(
            &parse("https://example.com"),
            false,
            false
        ));
        assert!(!is_internal_with_flags(
            &parse("file:///etc/passwd"),
            false,
            false
        ));
        assert!(!is_internal_with_flags(
            &parse("javascript:alert(1)"),
            false,
            false
        ));
        assert!(!is_internal_with_flags(
            &parse("data:text/html,<h1>hi</h1>"),
            false,
            false
        ));
        assert!(!is_internal_with_flags(
            &parse("mailto:user@example.com"),
            false,
            false
        ));
        assert!(!is_internal_with_flags(&parse("tel:+123456"), false, false));

        // Dev build (dev=true, windows=false)
        assert!(is_internal_with_flags(
            &parse("http://localhost:5173/home"),
            true,
            false
        ));
        assert!(is_internal_with_flags(
            &parse("blob:http://localhost:5173/550e8400-e29b-41d4-a716-446655440000"),
            true,
            false
        ));
        assert!(!is_internal_with_flags(
            &parse("http://localhost:5174/home"),
            true,
            false
        ));
        assert!(!is_internal_with_flags(
            &parse("https://localhost:5173/home"),
            true,
            false
        ));
        assert!(!is_internal_with_flags(
            &parse("http://localhost/home"),
            true,
            false
        ));

        // Windows build (dev=false, windows=true)
        assert!(is_internal_with_flags(
            &parse("http://tauri.localhost/home"),
            false,
            true
        ));
        assert!(is_internal_with_flags(
            &parse("https://tauri.localhost/home"),
            false,
            true
        ));
        assert!(is_internal_with_flags(
            &parse("blob:https://tauri.localhost/uuid"),
            false,
            true
        ));
        assert!(!is_internal_with_flags(
            &parse("http://tauri.localhost:9999/home"),
            false,
            true
        ));
    }

    #[test]
    fn decide_navigation_respects_frame_knowledge_and_schemes() {
        let internal = parse("tauri://localhost/files");
        assert_eq!(
            decide_navigation_with_flags(&internal, NavigationFrame::MainFrame, false, false),
            NavigationAction::Allow
        );
        assert_eq!(
            decide_navigation_with_flags(&internal, NavigationFrame::Unknown, false, false),
            NavigationAction::Allow
        );

        let srcdoc = parse("about:srcdoc");
        assert_eq!(
            decide_navigation_with_flags(&srcdoc, NavigationFrame::Unknown, false, false),
            NavigationAction::Allow
        );

        for ext in [
            "https://example.com/page",
            "http://example.com/page",
            "mailto:hi@example.com",
            "tel:+79991234567",
        ] {
            let url = parse(ext);
            assert_eq!(
                decide_navigation_with_flags(&url, NavigationFrame::MainFrame, false, false),
                NavigationAction::DenyAndOpenExternal,
                "main frame {ext}"
            );
            assert_eq!(
                decide_navigation_with_flags(&url, NavigationFrame::Unknown, false, false),
                NavigationAction::DenySilently,
                "unknown frame {ext} must not open browser"
            );
        }

        for denied in [
            "file:///etc/passwd",
            "javascript:alert(1)",
            "data:text/html,hi",
            "custom://open-something",
            "ftp://example.com/a",
        ] {
            let url = parse(denied);
            assert_eq!(
                decide_navigation_with_flags(&url, NavigationFrame::MainFrame, false, false),
                NavigationAction::DenySilently,
                "main frame {denied}"
            );
            assert_eq!(
                decide_navigation_with_flags(&url, NavigationFrame::Unknown, false, false),
                NavigationAction::DenySilently,
                "unknown frame {denied}"
            );
        }
    }

    #[test]
    fn decide_new_window_navigates_app_origin_opens_external_and_denies_other() {
        assert_eq!(
            decide_new_window_with_flags(&parse("tauri://localhost/docs/1"), false, false),
            NewWindowAction::NavigateMain
        );
        assert_eq!(
            decide_new_window_with_flags(&parse("http://localhost:5173/docs/1"), true, false),
            NewWindowAction::NavigateMain
        );
        // Never wipe out main window with about:blank / about:srcdoc / blob:
        assert_eq!(
            decide_new_window_with_flags(&parse("about:blank"), false, false),
            NewWindowAction::DenySilently
        );
        assert_eq!(
            decide_new_window_with_flags(&parse("about:srcdoc"), false, false),
            NewWindowAction::DenySilently
        );
        assert_eq!(
            decide_new_window_with_flags(&parse("blob:tauri://localhost/uuid"), false, false),
            NewWindowAction::DenySilently
        );

        for ext in [
            "https://example.com",
            "http://example.com",
            "mailto:a@b.c",
            "tel:+123",
        ] {
            assert_eq!(
                decide_new_window_with_flags(&parse(ext), false, false),
                NewWindowAction::OpenExternal,
                "{ext}"
            );
        }

        for denied in [
            "file:///etc/passwd",
            "javascript:alert(1)",
            "data:text/html,hi",
            "custom://foo",
        ] {
            assert_eq!(
                decide_new_window_with_flags(&parse(denied), false, false),
                NewWindowAction::DenySilently,
                "{denied}"
            );
        }
    }

    #[test]
    fn unique_download_path_avoids_overwriting_and_sanitizes_name() {
        let dir = tempdir().unwrap();

        let p1 = unique_download_path(dir.path(), "report.pdf");
        assert_eq!(p1, dir.path().join("report.pdf"));

        fs::write(&p1, b"1").unwrap();
        let p2 = unique_download_path(dir.path(), "report.pdf");
        assert_eq!(p2, dir.path().join("report (2).pdf"));

        fs::write(&p2, b"2").unwrap();
        let p3 = unique_download_path(dir.path(), "report.pdf");
        assert_eq!(p3, dir.path().join("report (3).pdf"));

        // No extension
        let readme = dir.path().join("README");
        fs::write(&readme, b"hi").unwrap();
        assert_eq!(
            unique_download_path(dir.path(), "README"),
            dir.path().join("README (2)")
        );

        // Hidden dotfile stripped of leading dots
        let env_file = dir.path().join("env");
        fs::write(&env_file, b"x").unwrap();
        assert_eq!(
            unique_download_path(dir.path(), ".env"),
            dir.path().join("env (2)")
        );

        // Multi-dot filename
        let archive = dir.path().join("backup.2026.tar.gz");
        fs::write(&archive, b"x").unwrap();
        assert_eq!(
            unique_download_path(dir.path(), "backup.2026.tar.gz"),
            dir.path().join("backup.2026.tar (2).gz")
        );

        // Traversal, backslashes, control chars, whitespace, and empty fallback
        assert_eq!(
            unique_download_path(dir.path(), "../../etc/passwd"),
            dir.path().join("passwd")
        );
        assert_eq!(
            unique_download_path(dir.path(), "..\\..\\evil.exe"),
            dir.path().join("evil.exe")
        );
        assert_eq!(
            unique_download_path(dir.path(), "   "),
            dir.path().join("download")
        );
        assert_eq!(
            unique_download_path(dir.path(), ""),
            dir.path().join("download")
        );

        // Broken / dangling symlinks must be treated as collisions
        #[cfg(unix)]
        {
            use std::os::unix::fs::symlink;
            let missing_target = dir.path().join("nonexistent_target");
            symlink(&missing_target, dir.path().join("broken.pdf")).unwrap();
            assert_eq!(
                unique_download_path(dir.path(), "broken.pdf"),
                dir.path().join("broken (2).pdf")
            );
            symlink(&missing_target, dir.path().join("broken (2).pdf")).unwrap();
            assert_eq!(
                unique_download_path(dir.path(), "broken.pdf"),
                dir.path().join("broken (3).pdf")
            );
        }
    }

    #[test]
    fn sanitize_download_name_table() {
        let cases = [
            ("report.pdf", "report.pdf"),
            ("Отчёт за 2026 год.pdf", "Отчёт за 2026 год.pdf"),
            (".bashrc", "bashrc"),
            (".env", "env"),
            ("..hidden.txt", "hidden.txt"),
            ("...", "download"),
            (". .bashrc", "bashrc"),
            ("..\\..\\evil.exe", "evil.exe"),
            ("../../etc/passwd", "passwd"),
            ("C:\\Users\\vlad\\file.txt", "file.txt"),
            ("a/b\\c/doc.md", "doc.md"),
            ("   ", "download"),
            ("", "download"),
            (".", "download"),
            ("..", "download"),
            ("bad\0\r\n\tname.txt", "badname.txt"),
            ("\0\r\n", "download"),
        ];
        for (input, expected) in cases {
            assert_eq!(sanitize_download_name(input), expected, "input={input:?}");
        }

        // Long ASCII name cut to <= 200 bytes keeping extension
        let long_ascii = format!("{}.pdf", "a".repeat(250));
        let cut_ascii = sanitize_download_name(&long_ascii);
        assert!(cut_ascii.len() <= 200, "len={}", cut_ascii.len());
        assert!(cut_ascii.ends_with(".pdf"), "cut={cut_ascii}");

        // Long Cyrillic name cut on UTF-8 char boundary keeping extension
        let long_cyr = format!("{}.docx", "я".repeat(120));
        let cut_cyr = sanitize_download_name(&long_cyr);
        assert!(cut_cyr.len() <= 200, "len={}", cut_cyr.len());
        assert!(cut_cyr.ends_with(".docx"), "cut={cut_cyr}");
        assert_eq!(cut_cyr, format!("{}.docx", "я".repeat(97)));

        // Long Cyrillic name without extension
        let long_no_ext = "я".repeat(120);
        let cut_no_ext = sanitize_download_name(&long_no_ext);
        assert!(cut_no_ext.len() <= 200, "len={}", cut_no_ext.len());
        assert_eq!(cut_no_ext, "я".repeat(100));

        // Pathologically long extension still <= 200 bytes
        let long_ext = format!("a.{}", "x".repeat(220));
        let cut_ext = sanitize_download_name(&long_ext);
        assert!(cut_ext.len() <= 200, "len={}", cut_ext.len());
    }

    #[test]
    fn prepare_download_destination_denies_when_no_dir_or_uncreatable() {
        let dir = tempdir().unwrap();

        // Even when wry pre-populated `destination` inside an existing writable CWD,
        // a missing `download_dir` MUST deny the download instead of falling back.
        let mut dest_existing_parent = dir.path().join("report.pdf");
        let orig = dest_existing_parent.clone();
        assert!(!prepare_download_destination(
            None,
            &mut dest_existing_parent
        ));
        assert_eq!(dest_existing_parent, orig);

        let mut dest = PathBuf::from("/some/cwd/report.pdf");
        assert!(!prepare_download_destination(None, &mut dest));
        assert_eq!(dest, PathBuf::from("/some/cwd/report.pdf"));

        let mut dest_rel = PathBuf::from("/some/cwd/report.pdf");
        assert!(!prepare_download_destination(
            Some(PathBuf::from("relative/downloads")),
            &mut dest_rel
        ));
        assert_eq!(dest_rel, PathBuf::from("/some/cwd/report.pdf"));

        let file_not_dir = dir.path().join("blocker");
        fs::write(&file_not_dir, b"file").unwrap();
        let mut dest2 = PathBuf::from("/some/cwd/report.pdf");
        assert!(!prepare_download_destination(
            Some(file_not_dir),
            &mut dest2
        ));

        let mut dest3 = PathBuf::from("/some/raw/..\\.bashrc");
        assert!(prepare_download_destination(
            Some(dir.path().to_path_buf()),
            &mut dest3
        ));
        assert_eq!(dest3, dir.path().join("bashrc"));
    }

    #[test]
    fn hidden_flag_and_startup_window_policy() {
        assert!(!has_hidden_arg(["qspace-desktop"]));
        assert!(!has_hidden_arg(["--hidden"]));
        assert!(has_hidden_arg(["qspace-desktop", "--hidden"]));
        assert!(has_hidden_arg(["qspace-desktop", "--foo", "--hidden"]));

        assert!(should_open_window_on_start(false, true));
        assert!(!should_open_window_on_start(true, true));
        assert!(should_open_window_on_start(true, false));
        assert!(should_open_window_on_start(false, false));
    }
}
