use std::fmt;
use std::io::{BufRead, BufReader, ErrorKind, Write};
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::thread;
use std::time::{Duration, Instant};

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::{AgentError, locate};

pub const INFO_TIMEOUT: Duration = Duration::from_secs(10);
pub const SERVICE_TIMEOUT: Duration = Duration::from_secs(60);
pub const SETUP_TIMEOUT: Duration = Duration::from_secs(120);

const POLL_INTERVAL: Duration = Duration::from_millis(10);
const MAX_CLI_LINE_BYTES: usize = 8 * 1024 * 1024;
const POST_EXIT_STDOUT_GRACE: Duration = Duration::from_secs(1);

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AgentInfo {
    pub version: String,
    pub configured: bool,
    pub signed_in: bool,
    pub autostart: bool,
    pub running: bool,
    #[serde(default)]
    pub socket: Option<String>,
    #[serde(default)]
    pub root: Option<String>,
    #[serde(default)]
    pub node_id: Option<String>,
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub hub_url: Option<String>,
    #[serde(default)]
    pub email: Option<String>,
    #[serde(default)]
    pub default_root: Option<String>,
}

#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetupRequest {
    pub hub_url: String,
    pub user_token: String,
    pub root: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mode: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub allow_existing: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub autostart: Option<bool>,
}

impl fmt::Debug for SetupRequest {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("SetupRequest")
            .field("hub_url", &self.hub_url)
            .field("user_token", &"[REDACTED]")
            .field("root", &self.root)
            .field("name", &self.name)
            .field("mode", &self.mode)
            .field("allow_existing", &self.allow_existing)
            .field("autostart", &self.autostart)
            .finish()
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SetupResult {
    pub node_id: String,
    pub name: String,
    pub root: String,
    pub socket: String,
    pub started: String,
    #[serde(default)]
    pub autostart: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ServiceAction {
    Start,
    Stop,
}

impl ServiceAction {
    fn as_arg(self) -> &'static str {
        match self {
            Self::Start => "start",
            Self::Stop => "stop",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ServiceResult {
    pub running: bool,
}

pub fn info() -> Result<AgentInfo, AgentError> {
    let bin = locate::find_agent()
        .ok_or_else(|| AgentError::new("agent_missing", "qspace-agent binary not found"))?;
    info_with_bin(&bin, INFO_TIMEOUT)
}

pub fn setup(req: SetupRequest) -> Result<SetupResult, AgentError> {
    let bin = locate::find_agent()
        .ok_or_else(|| AgentError::new("agent_missing", "qspace-agent binary not found"))?;
    setup_with_bin(&bin, req, SETUP_TIMEOUT)
}

pub fn service(action: ServiceAction) -> Result<ServiceResult, AgentError> {
    let bin = locate::find_agent()
        .ok_or_else(|| AgentError::new("agent_missing", "qspace-agent binary not found"))?;
    service_with_bin(&bin, action, SERVICE_TIMEOUT)
}

pub fn info_with_bin(bin: &Path, timeout: Duration) -> Result<AgentInfo, AgentError> {
    run_cli_json(bin, &["info", "--json"], None, timeout)
}

pub fn setup_with_bin(
    bin: &Path,
    req: SetupRequest,
    timeout: Duration,
) -> Result<SetupResult, AgentError> {
    let payload = serde_json::to_vec(&req)
        .map_err(|_| AgentError::new("invalid_request", "failed to serialize setup request"))?;
    run_cli_json(bin, &["setup", "--json"], Some(payload), timeout)
}

pub fn service_with_bin(
    bin: &Path,
    action: ServiceAction,
    timeout: Duration,
) -> Result<ServiceResult, AgentError> {
    run_cli_json(bin, &["service", action.as_arg(), "--json"], None, timeout)
}

enum StdoutMsg {
    Line(Vec<u8>),
    Empty,
    TooLong,
    IoError(String),
}

fn spawn_with_retry(cmd: &mut Command) -> Result<std::process::Child, AgentError> {
    for attempt in 0..5 {
        match cmd.spawn() {
            Ok(child) => return Ok(child),
            Err(err) if err.kind() == ErrorKind::NotFound => {
                return Err(AgentError::new(
                    "agent_missing",
                    "qspace-agent binary not found",
                ));
            }
            Err(err) if err.kind() == ErrorKind::ExecutableFileBusy && attempt < 4 => {
                thread::sleep(Duration::from_millis(10));
            }
            Err(err) => {
                return Err(AgentError::new(
                    "spawn_failed",
                    format!("failed to start qspace-agent: {err}"),
                ));
            }
        }
    }
    unreachable!()
}

fn read_first_line_bounded(pipe: std::process::ChildStdout) -> StdoutMsg {
    let mut reader = BufReader::new(pipe);
    let mut buf = Vec::new();
    loop {
        match reader.fill_buf() {
            Ok([]) => {
                return if buf.is_empty() {
                    StdoutMsg::Empty
                } else {
                    if buf.last() == Some(&b'\r') {
                        buf.pop();
                    }
                    StdoutMsg::Line(buf)
                };
            }
            Ok(chunk) => {
                if let Some(pos) = chunk.iter().position(|&b| b == b'\n') {
                    if buf.len() + pos > MAX_CLI_LINE_BYTES {
                        return StdoutMsg::TooLong;
                    }
                    buf.extend_from_slice(&chunk[..pos]);
                    reader.consume(pos + 1);
                    if buf.last() == Some(&b'\r') {
                        buf.pop();
                    }
                    return StdoutMsg::Line(buf);
                }
                if buf.len() + chunk.len() > MAX_CLI_LINE_BYTES {
                    return StdoutMsg::TooLong;
                }
                buf.extend_from_slice(chunk);
                let len = chunk.len();
                reader.consume(len);
            }
            Err(err) if err.kind() == ErrorKind::Interrupted => continue,
            Err(err) => return StdoutMsg::IoError(err.to_string()),
        }
    }
}

fn run_cli_json<T: DeserializeOwned>(
    bin: &Path,
    args: &[&str],
    stdin_payload: Option<Vec<u8>>,
    timeout: Duration,
) -> Result<T, AgentError> {
    let mut cmd = Command::new(bin);
    cmd.args(args)
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .stdin(if stdin_payload.is_some() {
            Stdio::piped()
        } else {
            Stdio::null()
        });

    let mut child = spawn_with_retry(&mut cmd)?;

    let (stdout_tx, stdout_rx) = mpsc::channel();
    if let Some(stdout_pipe) = child.stdout.take() {
        thread::spawn(move || {
            let msg = read_first_line_bounded(stdout_pipe);
            let _ = stdout_tx.send(msg);
        });
    } else {
        let _ = stdout_tx.send(StdoutMsg::Empty);
    }

    if let Some(payload) = stdin_payload
        && let Some(mut stdin) = child.stdin.take()
    {
        thread::spawn(move || {
            let _ = stdin.write_all(&payload);
            let _ = stdin.flush();
        });
    }

    let deadline = Instant::now() + timeout;
    let mut stdout_msg: Option<StdoutMsg> = None;

    let exit_status = loop {
        if stdout_msg.is_none()
            && let Ok(msg) = stdout_rx.try_recv()
        {
            stdout_msg = Some(msg);
        }

        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) => {
                let now = Instant::now();
                if now >= deadline {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err(AgentError::new(
                        "timeout",
                        format!("qspace-agent timed out after {}ms", timeout.as_millis()),
                    ));
                }
                let wait = POLL_INTERVAL.min(deadline - now);
                if stdout_msg.is_none() {
                    if let Ok(msg) = stdout_rx.recv_timeout(wait) {
                        stdout_msg = Some(msg);
                    }
                } else {
                    thread::sleep(wait);
                }
            }
            Err(err) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(AgentError::new(
                    "io_error",
                    format!("failed waiting for qspace-agent: {err}"),
                ));
            }
        }
    };

    #[cfg(unix)]
    {
        use std::os::unix::process::ExitStatusExt;
        if let Some(sig) = exit_status.signal() {
            return Err(AgentError::new(
                "agent_crashed",
                format!("qspace-agent terminated by signal {sig}"),
            ));
        }
    }
    #[cfg(not(unix))]
    let _ = exit_status;

    if stdout_msg.is_none() {
        let remaining = deadline.saturating_duration_since(Instant::now());
        let grace = remaining.min(POST_EXIT_STDOUT_GRACE);
        if let Ok(msg) = stdout_rx.recv_timeout(grace) {
            stdout_msg = Some(msg);
        }
    }

    let stdout_bytes = match stdout_msg {
        Some(StdoutMsg::Line(bytes)) => bytes,
        Some(StdoutMsg::TooLong) => {
            return Err(AgentError::new(
                "bad_reply",
                "qspace-agent output exceeded 8 MiB limit",
            ));
        }
        Some(StdoutMsg::IoError(msg)) => {
            return Err(AgentError::new(
                "io_error",
                format!("failed reading qspace-agent output: {msg}"),
            ));
        }
        Some(StdoutMsg::Empty) | None => {
            return Err(AgentError::new(
                "agent_too_old",
                "qspace-agent produced no JSON output",
            ));
        }
    };

    let Ok(stdout_text) = String::from_utf8(stdout_bytes) else {
        return Err(AgentError::new(
            "agent_too_old",
            "qspace-agent did not return valid UTF-8 JSON",
        ));
    };

    let trimmed = stdout_text.trim();
    if trimmed.is_empty() {
        return Err(AgentError::new(
            "agent_too_old",
            "qspace-agent produced no JSON output",
        ));
    }

    let val: Value = serde_json::from_str(trimmed)
        .map_err(|_| AgentError::new("agent_too_old", "qspace-agent did not return valid JSON"))?;

    match val.get("ok").and_then(Value::as_bool) {
        Some(true) => serde_json::from_value(val).map_err(|err| {
            AgentError::new(
                "invalid_response",
                format!("unexpected qspace-agent JSON payload: {err}"),
            )
        }),
        Some(false) => {
            let code = val
                .get("code")
                .and_then(Value::as_str)
                .unwrap_or("agent_error");
            let message = val
                .get("error")
                .and_then(Value::as_str)
                .unwrap_or("qspace-agent command failed");
            let files = val.get("files").and_then(Value::as_u64);
            Err(AgentError::with_files(code, message, files))
        }
        None => Err(AgentError::new(
            "agent_too_old",
            "qspace-agent JSON response missing ok status",
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::tempdir;

    #[cfg(unix)]
    fn write_script(dir: &Path, name: &str, body: &str) -> std::path::PathBuf {
        use std::os::unix::fs::PermissionsExt;
        let path = dir.join(name);
        fs::write(&path, body).unwrap();
        fs::set_permissions(&path, fs::Permissions::from_mode(0o755)).unwrap();
        path
    }

    #[test]
    fn setup_request_debug_redacts_user_token() {
        let req = SetupRequest {
            hub_url: "https://hub.example.com".into(),
            user_token: "super-secret-token-12345".into(),
            root: "/home/user/Q Space".into(),
            name: Some("Laptop".into()),
            mode: Some("sync".into()),
            allow_existing: Some(true),
            autostart: Some(true),
        };
        let dbg = format!("{req:?}");
        assert!(
            !dbg.contains("super-secret-token-12345"),
            "Debug output leaked user_token: {dbg}"
        );
        assert!(dbg.contains("[REDACTED]"));
    }

    #[cfg(unix)]
    #[test]
    fn info_parses_json_response() {
        let dir = tempdir().unwrap();
        let bin = write_script(
            dir.path(),
            "qspace-agent",
            r#"#!/bin/sh
if [ "$1" = "info" ] && [ "$2" = "--json" ]; then
  printf '{"ok":true,"version":"0.4.0","configured":false,"signed_in":false,"autostart":false,"running":false,"socket":"/tmp/s.sock","root":null,"node_id":null,"name":null,"hub_url":null,"email":null,"default_root":"/home/u/Q Space"}\n'
  exit 0
fi
exit 2
"#,
        );
        let res = info_with_bin(&bin, Duration::from_secs(5)).unwrap();
        assert_eq!(res.version, "0.4.0");
        assert!(!res.configured);
        assert_eq!(res.node_id, None);
        assert_eq!(res.default_root.as_deref(), Some("/home/u/Q Space"));
    }

    #[cfg(unix)]
    #[test]
    fn setup_sends_stdin_json_and_never_puts_token_in_argv() {
        let dir = tempdir().unwrap();
        let captured_stdin = dir.path().join("stdin.json");
        let captured_argv = dir.path().join("argv.txt");
        let bin = write_script(
            dir.path(),
            "qspace-agent",
            &format!(
                r#"#!/bin/sh
printf '%s\n' "$*" > "{}"
cat > "{}"
printf '{{"ok":true,"node_id":"n1","name":"PC","root":"/x","socket":"/y","started":"systemd","autostart":true}}\n'
"#,
                captured_argv.display(),
                captured_stdin.display()
            ),
        );
        let req = SetupRequest {
            hub_url: "https://hub.example".into(),
            user_token: "tok_secret_xyz".into(),
            root: "/x".into(),
            name: Some("PC".into()),
            mode: None,
            allow_existing: Some(false),
            autostart: Some(true),
        };
        let res = setup_with_bin(&bin, req, Duration::from_secs(5)).unwrap();
        assert_eq!(res.node_id, "n1");
        assert_eq!(res.name, "PC");
        assert_eq!(res.root, "/x");
        assert_eq!(res.socket, "/y");
        assert_eq!(res.started, "systemd");
        assert!(res.autostart);

        let argv = fs::read_to_string(&captured_argv).unwrap();
        assert!(!argv.contains("tok_secret_xyz"));
        assert_eq!(argv.trim(), "setup --json");

        let stdin_val: Value =
            serde_json::from_str(&fs::read_to_string(&captured_stdin).unwrap()).unwrap();
        assert_eq!(stdin_val["hubUrl"], "https://hub.example");
        assert_eq!(stdin_val["userToken"], "tok_secret_xyz");
        assert_eq!(stdin_val["root"], "/x");
        assert_eq!(stdin_val["allowExisting"], false);
        assert_eq!(stdin_val["autostart"], true);
    }

    #[cfg(unix)]
    #[test]
    fn service_start_and_stop_work() {
        let dir = tempdir().unwrap();
        let bin = write_script(
            dir.path(),
            "qspace-agent",
            r#"#!/bin/sh
if [ "$1" = "service" ] && [ "$2" = "start" ] && [ "$3" = "--json" ]; then
  printf '{"ok":true,"running":true}\n'
  exit 0
fi
if [ "$1" = "service" ] && [ "$2" = "stop" ] && [ "$3" = "--json" ]; then
  printf '{"ok":true,"running":false}\n'
  exit 0
fi
exit 2
"#,
        );
        assert!(
            service_with_bin(&bin, ServiceAction::Start, Duration::from_secs(5))
                .unwrap()
                .running
        );
        assert!(
            !service_with_bin(&bin, ServiceAction::Stop, Duration::from_secs(5))
                .unwrap()
                .running
        );
    }

    #[cfg(unix)]
    #[test]
    fn failure_json_maps_to_agent_error_with_files() {
        let dir = tempdir().unwrap();
        let bin = write_script(
            dir.path(),
            "qspace-agent",
            r#"#!/bin/sh
printf '{"ok":false,"code":"dir_not_empty","error":"Folder has files","files":17}\n'
exit 1
"#,
        );
        let err = info_with_bin(&bin, Duration::from_secs(5)).unwrap_err();
        assert_eq!(err.code, "dir_not_empty");
        assert_eq!(err.message, "Folder has files");
        assert_eq!(err.files, Some(17));
    }

    #[cfg(unix)]
    #[test]
    fn older_binary_without_json_returns_agent_too_old() {
        let dir = tempdir().unwrap();
        let bin = write_script(
            dir.path(),
            "qspace-agent",
            r#"#!/bin/sh
echo "usage: qspace-agent [sync|status]" >&2
exit 2
"#,
        );
        let err = info_with_bin(&bin, Duration::from_secs(5)).unwrap_err();
        assert_eq!(err.code, "agent_too_old");
    }

    #[test]
    fn missing_binary_returns_agent_missing() {
        let dir = tempdir().unwrap();
        let missing = dir.path().join("no-such-agent");
        let err = info_with_bin(&missing, Duration::from_secs(2)).unwrap_err();
        assert_eq!(err.code, "agent_missing");
    }

    #[cfg(unix)]
    #[test]
    fn timeout_kills_child_and_returns_timeout() {
        let dir = tempdir().unwrap();
        let bin = write_script(
            dir.path(),
            "qspace-agent",
            r#"#!/bin/sh
exec sleep 5
"#,
        );
        let start = Instant::now();
        let err = info_with_bin(&bin, Duration::from_millis(150)).unwrap_err();
        assert_eq!(err.code, "timeout");
        assert!(start.elapsed() < Duration::from_secs(2));
    }

    #[cfg(unix)]
    #[test]
    fn timeout_when_stdin_never_read_with_1mib_payload() {
        let dir = tempdir().unwrap();
        let bin = write_script(
            dir.path(),
            "qspace-agent",
            r#"#!/bin/sh
exec sleep 5
"#,
        );
        let req = SetupRequest {
            hub_url: "https://hub.example".into(),
            user_token: "tok_secret".into(),
            root: "a".repeat(1024 * 1024),
            name: None,
            mode: None,
            allow_existing: None,
            autostart: None,
        };
        let start = Instant::now();
        let err = setup_with_bin(&bin, req, Duration::from_millis(150)).unwrap_err();
        assert_eq!(err.code, "timeout");
        assert!(
            start.elapsed() < Duration::from_secs(2),
            "timed out in {:?}",
            start.elapsed()
        );
    }

    #[cfg(unix)]
    #[test]
    fn returns_promptly_when_grandchild_holds_stdout_open() {
        let dir = tempdir().unwrap();
        let bin = write_script(
            dir.path(),
            "qspace-agent",
            r#"#!/bin/sh
(sleep 5) &
printf '{"ok":true,"node_id":"n1","name":"PC","root":"/x","socket":"/y","started":"detached"}\n'
exit 0
"#,
        );
        let req = SetupRequest {
            hub_url: "https://hub.example".into(),
            user_token: "tok".into(),
            root: "/x".into(),
            name: None,
            mode: None,
            allow_existing: None,
            autostart: None,
        };
        let start = Instant::now();
        let res = setup_with_bin(&bin, req, Duration::from_secs(5)).unwrap();
        assert_eq!(res.started, "detached");
        assert!(!res.autostart);
        assert!(
            start.elapsed() < Duration::from_secs(2),
            "took {:?}, waited for grandchild EOF",
            start.elapsed()
        );
    }

    #[cfg(unix)]
    #[test]
    fn signal_killed_child_returns_agent_crashed() {
        let dir = tempdir().unwrap();
        let bin = write_script(
            dir.path(),
            "qspace-agent",
            r#"#!/bin/sh
kill -9 $$
"#,
        );
        let err = info_with_bin(&bin, Duration::from_secs(5)).unwrap_err();
        assert_eq!(err.code, "agent_crashed");
    }
}
