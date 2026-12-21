use std::ffi::OsStr;
use std::fs;
use std::path::{Path, PathBuf};

const AGENT_BINARY_NAME: &str = "qspace-agent";

pub fn find_agent() -> Option<PathBuf> {
    let env_bin = std::env::var_os("QSPACE_AGENT_BIN")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from);
    let exe_dir = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(Path::to_path_buf));
    let home = std::env::var_os("HOME").map(PathBuf::from);
    let path_env = std::env::var_os("PATH");

    find_agent_in(
        env_bin.as_deref(),
        exe_dir.as_deref(),
        home.as_deref(),
        path_env.as_deref(),
    )
}

pub fn find_agent_in(
    env_bin: Option<&Path>,
    exe_dir: Option<&Path>,
    home: Option<&Path>,
    path_env: Option<&OsStr>,
) -> Option<PathBuf> {
    if let Some(bin) = env_bin.filter(|p| !p.as_os_str().is_empty()) {
        return is_executable_file(bin).then(|| bin.to_path_buf());
    }

    if let Some(dir) = exe_dir {
        let candidate = dir.join(AGENT_BINARY_NAME);
        if is_executable_file(&candidate) {
            return Some(candidate);
        }
    }

    if let Some(home_dir) = home {
        let candidate = home_dir.join(".local").join("bin").join(AGENT_BINARY_NAME);
        if is_executable_file(&candidate) {
            return Some(candidate);
        }
    }

    if let Some(paths) = path_env {
        for dir in std::env::split_paths(paths) {
            let candidate = dir.join(AGENT_BINARY_NAME);
            if is_executable_file(&candidate) {
                return Some(candidate);
            }
        }
    }

    None
}

fn is_executable_file(path: &Path) -> bool {
    let Ok(meta) = fs::metadata(path) else {
        return false;
    };
    if !meta.is_file() {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        meta.permissions().mode() & 0o111 != 0
    }
    #[cfg(not(unix))]
    {
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    fn create_file(path: &Path, executable: bool) {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).unwrap();
        }
        fs::write(path, "#!/bin/sh\nexit 0\n").unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = if executable { 0o755 } else { 0o644 };
            fs::set_permissions(path, fs::Permissions::from_mode(mode)).unwrap();
        }
        #[cfg(not(unix))]
        let _ = executable;
    }

    #[test]
    fn env_bin_overrides_all_other_sources() {
        let dir = tempdir().unwrap();
        let env_bin = dir.path().join("custom/qspace-agent");
        let exe_dir = dir.path().join("exe");
        let home = dir.path().join("home");
        let path_dir = dir.path().join("path_bin");

        create_file(&env_bin, true);
        create_file(&exe_dir.join("qspace-agent"), true);
        create_file(&home.join(".local/bin/qspace-agent"), true);
        create_file(&path_dir.join("qspace-agent"), true);

        let found = find_agent_in(
            Some(&env_bin),
            Some(&exe_dir),
            Some(&home),
            Some(path_dir.as_os_str()),
        );
        assert_eq!(found, Some(env_bin));
    }

    #[test]
    fn env_bin_missing_returns_none_without_fallback() {
        let dir = tempdir().unwrap();
        let missing = dir.path().join("does-not-exist");
        let exe_dir = dir.path().join("exe");
        let home = dir.path().join("home");
        let path_dir = dir.path().join("path_bin");

        create_file(&exe_dir.join("qspace-agent"), true);
        create_file(&home.join(".local/bin/qspace-agent"), true);
        create_file(&path_dir.join("qspace-agent"), true);

        let found = find_agent_in(
            Some(&missing),
            Some(&exe_dir),
            Some(&home),
            Some(path_dir.as_os_str()),
        );
        assert_eq!(found, None);
    }

    #[test]
    fn empty_env_bin_falls_back_to_other_sources() {
        let dir = tempdir().unwrap();
        let exe_dir = dir.path().join("exe");
        let home = dir.path().join("home");
        let path_dir = dir.path().join("path_bin");

        let exe_bin = exe_dir.join("qspace-agent");
        create_file(&exe_bin, true);
        create_file(&home.join(".local/bin/qspace-agent"), true);
        create_file(&path_dir.join("qspace-agent"), true);

        let found = find_agent_in(
            Some(Path::new("")),
            Some(&exe_dir),
            Some(&home),
            Some(path_dir.as_os_str()),
        );
        assert_eq!(found, Some(exe_bin));
    }

    #[test]
    fn exe_dir_beats_home_and_path() {
        let dir = tempdir().unwrap();
        let exe_dir = dir.path().join("exe");
        let home = dir.path().join("home");
        let path_dir = dir.path().join("path_bin");

        let exe_bin = exe_dir.join("qspace-agent");
        create_file(&exe_bin, true);
        create_file(&home.join(".local/bin/qspace-agent"), true);
        create_file(&path_dir.join("qspace-agent"), true);

        let found = find_agent_in(
            None,
            Some(&exe_dir),
            Some(&home),
            Some(path_dir.as_os_str()),
        );
        assert_eq!(found, Some(exe_bin));
    }

    #[test]
    fn home_local_bin_beats_path() {
        let dir = tempdir().unwrap();
        let exe_dir = dir.path().join("exe");
        let home = dir.path().join("home");
        let path_dir = dir.path().join("path_bin");

        let home_bin = home.join(".local/bin/qspace-agent");
        create_file(&home_bin, true);
        create_file(&path_dir.join("qspace-agent"), true);

        let found = find_agent_in(
            None,
            Some(&exe_dir),
            Some(&home),
            Some(path_dir.as_os_str()),
        );
        assert_eq!(found, Some(home_bin));
    }

    #[test]
    fn path_fallback_skips_non_executable_and_directories() {
        let dir = tempdir().unwrap();
        let p1 = dir.path().join("p1");
        let p2 = dir.path().join("p2");
        let p3 = dir.path().join("p3");

        fs::create_dir_all(p1.join("qspace-agent")).unwrap();
        create_file(&p2.join("qspace-agent"), false);
        let p3_bin = p3.join("qspace-agent");
        create_file(&p3_bin, true);

        let joined = std::env::join_paths([&p1, &p2, &p3]).unwrap();
        let found = find_agent_in(None, None, None, Some(&joined));
        assert_eq!(found, Some(p3_bin));
    }

    #[test]
    fn returns_none_when_no_candidate_exists() {
        let dir = tempdir().unwrap();
        let found = find_agent_in(
            None,
            Some(dir.path()),
            Some(dir.path()),
            Some(dir.path().as_os_str()),
        );
        assert_eq!(found, None);
    }
}
