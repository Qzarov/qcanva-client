use std::collections::HashMap;
use std::fmt;
use std::io::ErrorKind;
use std::path::Path;
use std::process::{Child, Command};
use std::sync::{Arc, Mutex, OnceLock};
use std::thread;
use std::time::{Duration, Instant};

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::{AgentError, locate};

pub const INFO_TIMEOUT: Duration = Duration::from_secs(10);
pub const SERVICE_TIMEOUT: Duration = Duration::from_secs(60);
pub const LOGOUT_TIMEOUT: Duration = Duration::from_secs(60);
pub const SETUP_TIMEOUT: Duration = Duration::from_secs(120);

const POLL_INTERVAL: Duration = Duration::from_millis(5);
const MAX_CLI_LINE_BYTES: usize = 8 * 1024 * 1024;
const DRAIN_BYTE_BUDGET: usize = 1024 * 1024;
const STDIN_BYTE_BUDGET: usize = 1024 * 1024;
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

impl AgentInfo {
    /// A logged-out PC keeps `config.json` (`configured: true, signed_in: false`)
    /// and must be treated as unconfigured everywhere in the shell.
    pub fn is_configured_and_signed_in(&self) -> bool {
        self.configured && self.signed_in
    }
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

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LogoutResult {
    pub signed_in: bool,
    #[serde(default)]
    pub hub_notified: bool,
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

pub fn logout() -> Result<LogoutResult, AgentError> {
    let bin = locate::find_agent()
        .ok_or_else(|| AgentError::new("agent_missing", "qspace-agent binary not found"))?;
    logout_with_bin(&bin, LOGOUT_TIMEOUT)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum CliKind {
    Info,
    Service,
    Logout,
    Setup,
}

impl CliKind {
    fn killable_on_quit(self) -> bool {
        matches!(self, Self::Info | Self::Service | Self::Logout)
    }
}

type ChildSlot = Arc<Mutex<Option<Child>>>;

#[derive(Default)]
struct ChildRegistryInner {
    shutting_down: bool,
    next_id: u64,
    killable: HashMap<u64, ChildSlot>,
}

#[derive(Default)]
pub struct ChildRegistry {
    inner: Mutex<ChildRegistryInner>,
}

impl ChildRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    fn is_shutting_down(&self) -> bool {
        self.inner.lock().map(|g| g.shutting_down).unwrap_or(true)
    }

    fn register_killable(&self, child: Child) -> Result<(u64, ChildSlot), Child> {
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        if guard.shutting_down {
            return Err(child);
        }
        let id = guard.next_id;
        guard.next_id += 1;
        let slot = Arc::new(Mutex::new(Some(child)));
        guard.killable.insert(id, Arc::clone(&slot));
        Ok((id, slot))
    }

    fn unregister_killable(&self, id: u64) {
        if let Ok(mut guard) = self.inner.lock() {
            guard.killable.remove(&id);
        }
    }

    /// Marks the registry as shutting down and synchronously kills and reaps all
    /// live `info` and `service` children. Never kills `setup` children.
    pub fn kill_and_wait_killable(&self) {
        let slots: Vec<ChildSlot> = {
            let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            guard.shutting_down = true;
            guard.killable.drain().map(|(_, slot)| slot).collect()
        };

        for slot in slots {
            let mut guard = slot.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(mut child) = guard.take() {
                let _ = child.kill();
                let _ = child.wait();
            }
        }
    }
}

static GLOBAL_CHILDREN: OnceLock<ChildRegistry> = OnceLock::new();

fn global_children() -> &'static ChildRegistry {
    GLOBAL_CHILDREN.get_or_init(ChildRegistry::new)
}

/// Kills and reaps all in-flight `info` and `service` CLI child processes and
/// prevents new ones from spawning. Running `setup` processes are untouched.
pub fn kill_and_wait_killable_children() {
    global_children().kill_and_wait_killable();
}

enum TrackedChild<'a> {
    Killable {
        registry: &'a ChildRegistry,
        id: u64,
        slot: ChildSlot,
    },
    Protected(Option<Child>),
}

enum ChildWaitOutcome {
    Exited(std::process::ExitStatus),
    Running,
    KilledByShutdown,
    IoErr(std::io::Error),
}

impl TrackedChild<'_> {
    fn try_wait(&mut self) -> ChildWaitOutcome {
        match self {
            Self::Killable { slot, .. } => {
                let mut guard = slot.lock().unwrap_or_else(|e| e.into_inner());
                match guard.as_mut() {
                    Some(child) => match child.try_wait() {
                        Ok(Some(status)) => {
                            *guard = None;
                            ChildWaitOutcome::Exited(status)
                        }
                        Ok(None) => ChildWaitOutcome::Running,
                        Err(err) => {
                            if let Some(mut c) = guard.take() {
                                let _ = c.kill();
                                let _ = c.wait();
                            }
                            ChildWaitOutcome::IoErr(err)
                        }
                    },
                    None => ChildWaitOutcome::KilledByShutdown,
                }
            }
            Self::Protected(slot) => match slot.as_mut() {
                Some(child) => match child.try_wait() {
                    Ok(Some(status)) => {
                        *slot = None;
                        ChildWaitOutcome::Exited(status)
                    }
                    Ok(None) => ChildWaitOutcome::Running,
                    Err(err) => {
                        if let Some(mut c) = slot.take() {
                            let _ = c.kill();
                            let _ = c.wait();
                        }
                        ChildWaitOutcome::IoErr(err)
                    }
                },
                None => ChildWaitOutcome::KilledByShutdown,
            },
        }
    }

    /// Kills and waits the child if still owned here. Returns `true` if the child
    /// had already been killed by shutdown.
    fn kill_and_wait_for_timeout(&mut self) -> bool {
        match self {
            Self::Killable { slot, .. } => {
                let mut guard = slot.lock().unwrap_or_else(|e| e.into_inner());
                if let Some(mut child) = guard.take() {
                    let _ = child.kill();
                    let _ = child.wait();
                    false
                } else {
                    true
                }
            }
            Self::Protected(slot) => {
                if let Some(mut child) = slot.take() {
                    let _ = child.kill();
                    let _ = child.wait();
                }
                false
            }
        }
    }
}

impl Drop for TrackedChild<'_> {
    fn drop(&mut self) {
        match self {
            Self::Killable { registry, id, slot } => {
                {
                    let mut guard = slot.lock().unwrap_or_else(|e| e.into_inner());
                    if let Some(mut child) = guard.take() {
                        let _ = child.kill();
                        let _ = child.wait();
                    }
                }
                registry.unregister_killable(*id);
            }
            Self::Protected(slot) => {
                if let Some(mut child) = slot.take() {
                    let _ = child.kill();
                    let _ = child.wait();
                }
            }
        }
    }
}

pub fn info_with_bin(bin: &Path, timeout: Duration) -> Result<AgentInfo, AgentError> {
    info_with_bin_in_registry(bin, timeout, global_children())
}

pub fn info_with_bin_in_registry(
    bin: &Path,
    timeout: Duration,
    registry: &ChildRegistry,
) -> Result<AgentInfo, AgentError> {
    run_cli_json(
        bin,
        &["info", "--json"],
        None,
        timeout,
        CliKind::Info,
        registry,
    )
}

pub fn setup_with_bin(
    bin: &Path,
    req: SetupRequest,
    timeout: Duration,
) -> Result<SetupResult, AgentError> {
    setup_with_bin_in_registry(bin, req, timeout, global_children())
}

pub fn setup_with_bin_in_registry(
    bin: &Path,
    req: SetupRequest,
    timeout: Duration,
    registry: &ChildRegistry,
) -> Result<SetupResult, AgentError> {
    let payload = serde_json::to_vec(&req)
        .map_err(|_| AgentError::new("invalid_request", "failed to serialize setup request"))?;
    run_cli_json(
        bin,
        &["setup", "--json"],
        Some(payload),
        timeout,
        CliKind::Setup,
        registry,
    )
}

pub fn service_with_bin(
    bin: &Path,
    action: ServiceAction,
    timeout: Duration,
) -> Result<ServiceResult, AgentError> {
    service_with_bin_in_registry(bin, action, timeout, global_children())
}

pub fn service_with_bin_in_registry(
    bin: &Path,
    action: ServiceAction,
    timeout: Duration,
    registry: &ChildRegistry,
) -> Result<ServiceResult, AgentError> {
    run_cli_json(
        bin,
        &["service", action.as_arg(), "--json"],
        None,
        timeout,
        CliKind::Service,
        registry,
    )
}

pub fn logout_with_bin(bin: &Path, timeout: Duration) -> Result<LogoutResult, AgentError> {
    logout_with_bin_in_registry(bin, timeout, global_children())
}

pub fn logout_with_bin_in_registry(
    bin: &Path,
    timeout: Duration,
    registry: &ChildRegistry,
) -> Result<LogoutResult, AgentError> {
    run_cli_json(
        bin,
        &["logout", "--yes", "--json"],
        None,
        timeout,
        CliKind::Logout,
        registry,
    )
}

enum CapturedOutput {
    Line(Vec<u8>),
    TooLong,
    Empty,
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

fn parse_cli_output<T: DeserializeOwned>(
    output: CapturedOutput,
    signal: Option<i32>,
) -> Result<T, AgentError> {
    let bytes = match output {
        CapturedOutput::Line(b) => b,
        CapturedOutput::TooLong => {
            return Err(AgentError::new(
                "bad_reply",
                "qspace-agent output exceeded 8 MiB limit",
            ));
        }
        CapturedOutput::Empty => {
            if let Some(sig) = signal {
                return Err(AgentError::new(
                    "agent_crashed",
                    format!("qspace-agent terminated by signal {sig}"),
                ));
            }
            return Err(AgentError::new(
                "agent_too_old",
                "qspace-agent produced no JSON output",
            ));
        }
    };

    let Ok(stdout_text) = String::from_utf8(bytes) else {
        return Err(AgentError::new(
            "agent_too_old",
            "qspace-agent did not return valid UTF-8 JSON",
        ));
    };

    let trimmed = stdout_text.trim();
    if trimmed.is_empty() {
        if let Some(sig) = signal {
            return Err(AgentError::new(
                "agent_crashed",
                format!("qspace-agent terminated by signal {sig}"),
            ));
        }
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

#[cfg(unix)]
enum StdoutState {
    Reading(Vec<u8>),
    Captured(Vec<u8>),
    TooLong,
}

#[cfg(unix)]
fn drain_stdout_bounded<R: std::io::Read>(
    stream: &mut R,
    state: &mut StdoutState,
    eof: &mut bool,
    scratch: &mut [u8],
    limit: Instant,
    byte_budget: usize,
) -> bool {
    let mut drained: usize = 0;
    while !*eof && drained < byte_budget && Instant::now() < limit {
        let to_read = scratch.len().min(byte_budget - drained);
        match stream.read(&mut scratch[..to_read]) {
            Ok(0) => {
                *eof = true;
                break;
            }
            Ok(n) => {
                drained += n;
                let chunk = &scratch[..n];
                if let StdoutState::Reading(buf) = state {
                    if let Some(pos) = chunk.iter().position(|&b| b == b'\n') {
                        if buf.len() + pos > MAX_CLI_LINE_BYTES {
                            *state = StdoutState::TooLong;
                        } else {
                            buf.extend_from_slice(&chunk[..pos]);
                            if buf.last() == Some(&b'\r') {
                                buf.pop();
                            }
                            let line = std::mem::take(buf);
                            *state = StdoutState::Captured(line);
                        }
                    } else if buf.len() + chunk.len() > MAX_CLI_LINE_BYTES {
                        *state = StdoutState::TooLong;
                    } else {
                        buf.extend_from_slice(chunk);
                    }
                }
                // When already Captured or TooLong, keep draining & discarding
                // until the child exits so it never receives SIGPIPE from us.
            }
            Err(err) if err.kind() == ErrorKind::Interrupted => continue,
            Err(err) if err.kind() == ErrorKind::WouldBlock => break,
            Err(_) => {
                *eof = true;
                break;
            }
        }
    }
    drained > 0
}

#[cfg(unix)]
fn drain_stdout_ready<R: std::io::Read>(
    stream: &mut R,
    state: &mut StdoutState,
    eof: &mut bool,
    scratch: &mut [u8],
    byte_budget: usize,
) {
    let mut drained: usize = 0;
    while matches!(state, StdoutState::Reading(_)) && !*eof && drained < byte_budget {
        let to_read = scratch.len().min(byte_budget - drained);
        match stream.read(&mut scratch[..to_read]) {
            Ok(0) => {
                *eof = true;
                break;
            }
            Ok(n) => {
                drained += n;
                let chunk = &scratch[..n];
                if let StdoutState::Reading(buf) = state {
                    if let Some(pos) = chunk.iter().position(|&b| b == b'\n') {
                        if buf.len() + pos > MAX_CLI_LINE_BYTES {
                            *state = StdoutState::TooLong;
                        } else {
                            buf.extend_from_slice(&chunk[..pos]);
                            if buf.last() == Some(&b'\r') {
                                buf.pop();
                            }
                            let line = std::mem::take(buf);
                            *state = StdoutState::Captured(line);
                        }
                    } else if buf.len() + chunk.len() > MAX_CLI_LINE_BYTES {
                        *state = StdoutState::TooLong;
                    } else {
                        buf.extend_from_slice(chunk);
                    }
                }
            }
            Err(err) if err.kind() == ErrorKind::Interrupted => continue,
            Err(err) if err.kind() == ErrorKind::WouldBlock => break,
            Err(_) => {
                *eof = true;
                break;
            }
        }
    }
}

#[cfg(unix)]
fn drain_post_exit_stdout<R: std::io::Read>(
    stream: &mut R,
    mut stdout_state: StdoutState,
    mut stdout_eof: bool,
    scratch: &mut [u8],
    deadline: Instant,
) -> CapturedOutput {
    // Always perform one immediate non-blocking drain of bytes already buffered
    // by the exited child, even if `deadline` elapsed during the last poll slice.
    drain_stdout_ready(
        stream,
        &mut stdout_state,
        &mut stdout_eof,
        scratch,
        MAX_CLI_LINE_BYTES + 1,
    );

    let grace_deadline = deadline.min(Instant::now() + POST_EXIT_STDOUT_GRACE);
    while matches!(stdout_state, StdoutState::Reading(_)) && !stdout_eof {
        let made_progress = drain_stdout_bounded(
            stream,
            &mut stdout_state,
            &mut stdout_eof,
            scratch,
            grace_deadline,
            DRAIN_BYTE_BUDGET,
        );
        if !matches!(stdout_state, StdoutState::Reading(_)) || stdout_eof {
            break;
        }
        let now = Instant::now();
        if now >= grace_deadline {
            break;
        }
        if !made_progress {
            thread::sleep(POLL_INTERVAL.min(grace_deadline - now));
        }
    }

    match stdout_state {
        StdoutState::Captured(line) => CapturedOutput::Line(line),
        StdoutState::TooLong => CapturedOutput::TooLong,
        StdoutState::Reading(mut buf) => {
            if buf.last() == Some(&b'\r') {
                buf.pop();
            }
            if buf.is_empty() {
                CapturedOutput::Empty
            } else {
                CapturedOutput::Line(buf)
            }
        }
    }
}

#[cfg(unix)]
fn run_cli_json<T: DeserializeOwned>(
    bin: &Path,
    args: &[&str],
    stdin_payload: Option<Vec<u8>>,
    timeout: Duration,
    kind: CliKind,
    registry: &ChildRegistry,
) -> Result<T, AgentError> {
    use std::io::Write;
    use std::net::Shutdown;
    use std::os::fd::OwnedFd;
    use std::os::unix::net::UnixStream;
    use std::os::unix::process::ExitStatusExt;
    use std::process::Stdio;

    if kind.killable_on_quit() && registry.is_shutting_down() {
        return Err(AgentError::new("shutting_down", "application is exiting"));
    }

    let (mut parent_stdout, child_stdout) = UnixStream::pair().map_err(|err| {
        AgentError::new("io_error", format!("failed to create stdout socket: {err}"))
    })?;
    parent_stdout.set_nonblocking(true).map_err(|err| {
        AgentError::new(
            "io_error",
            format!("failed to set stdout nonblocking: {err}"),
        )
    })?;

    let mut cmd = Command::new(bin);
    cmd.args(args)
        .stdout(Stdio::from(OwnedFd::from(child_stdout)))
        .stderr(Stdio::null());

    let mut stdin_state = if let Some(payload) = stdin_payload {
        let (parent_stdin, child_stdin) = UnixStream::pair().map_err(|err| {
            AgentError::new("io_error", format!("failed to create stdin socket: {err}"))
        })?;
        parent_stdin.set_nonblocking(true).map_err(|err| {
            AgentError::new(
                "io_error",
                format!("failed to set stdin nonblocking: {err}"),
            )
        })?;
        cmd.stdin(Stdio::from(OwnedFd::from(child_stdin)));
        Some((parent_stdin, payload, 0usize))
    } else {
        cmd.stdin(Stdio::null());
        None
    };

    let raw_child = spawn_with_retry(&mut cmd)?;
    // Drop Command immediately so our copies of child_stdin / child_stdout are closed.
    drop(cmd);

    let mut child = if kind.killable_on_quit() {
        match registry.register_killable(raw_child) {
            Ok((id, slot)) => TrackedChild::Killable { registry, id, slot },
            Err(mut c) => {
                let _ = c.kill();
                let _ = c.wait();
                return Err(AgentError::new("shutting_down", "application is exiting"));
            }
        }
    } else {
        TrackedChild::Protected(Some(raw_child))
    };

    let deadline = Instant::now() + timeout;
    let mut stdout_state = StdoutState::Reading(Vec::new());
    let mut stdout_eof = false;
    let mut scratch = [0u8; 8192];

    let exit_status = loop {
        let mut made_progress = false;

        if let Some((stream, payload, offset)) = stdin_state.as_mut() {
            let mut close_stdin = false;
            let mut written_this_tick: usize = 0;
            while written_this_tick < STDIN_BYTE_BUDGET && Instant::now() < deadline {
                if *offset >= payload.len() {
                    let _ = stream.shutdown(Shutdown::Write);
                    close_stdin = true;
                    break;
                }
                let end = payload
                    .len()
                    .min(*offset + (STDIN_BYTE_BUDGET - written_this_tick));
                match stream.write(&payload[*offset..end]) {
                    Ok(0) => {
                        close_stdin = true;
                        break;
                    }
                    Ok(n) => {
                        *offset += n;
                        written_this_tick += n;
                        made_progress = true;
                    }
                    Err(err) if err.kind() == ErrorKind::Interrupted => continue,
                    Err(err) if err.kind() == ErrorKind::WouldBlock => break,
                    Err(_) => {
                        // Early EPIPE/reset from child is not an error by itself; the reply decides.
                        close_stdin = true;
                        break;
                    }
                }
            }
            if close_stdin {
                stdin_state = None;
            }
        }

        if drain_stdout_bounded(
            &mut parent_stdout,
            &mut stdout_state,
            &mut stdout_eof,
            &mut scratch,
            deadline,
            DRAIN_BYTE_BUDGET,
        ) {
            made_progress = true;
        }

        match child.try_wait() {
            ChildWaitOutcome::Exited(status) => break status,
            ChildWaitOutcome::KilledByShutdown => {
                return Err(AgentError::new("shutting_down", "application is exiting"));
            }
            ChildWaitOutcome::Running => {
                let now = Instant::now();
                if now >= deadline {
                    if child.kill_and_wait_for_timeout() {
                        return Err(AgentError::new("shutting_down", "application is exiting"));
                    }
                    return Err(AgentError::new(
                        "timeout",
                        format!("qspace-agent timed out after {}ms", timeout.as_millis()),
                    ));
                }
                if !made_progress {
                    thread::sleep(POLL_INTERVAL.min(deadline - now));
                }
            }
            ChildWaitOutcome::IoErr(err) => {
                return Err(AgentError::new(
                    "io_error",
                    format!("failed waiting for qspace-agent: {err}"),
                ));
            }
        }
    };

    // Child has exited: drop stdin immediately so no grandchild can keep reading our payload.
    drop(stdin_state);

    let captured = drain_post_exit_stdout(
        &mut parent_stdout,
        stdout_state,
        stdout_eof,
        &mut scratch,
        deadline,
    );

    drop(parent_stdout);

    parse_cli_output(captured, exit_status.signal())
}

// Windows support is a later phase; keep a compiling thread-based fallback.
#[cfg(not(unix))]
fn run_cli_json<T: DeserializeOwned>(
    bin: &Path,
    args: &[&str],
    stdin_payload: Option<Vec<u8>>,
    timeout: Duration,
    kind: CliKind,
    registry: &ChildRegistry,
) -> Result<T, AgentError> {
    use std::io::{BufRead, BufReader, Write};
    use std::process::Stdio;
    use std::sync::mpsc::{self, RecvTimeoutError};

    if kind.killable_on_quit() && registry.is_shutting_down() {
        return Err(AgentError::new("shutting_down", "application is exiting"));
    }

    let mut cmd = Command::new(bin);
    cmd.args(args)
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .stdin(if stdin_payload.is_some() {
            Stdio::piped()
        } else {
            Stdio::null()
        });

    let mut raw_child = spawn_with_retry(&mut cmd)?;

    let (stdout_tx, stdout_rx) = mpsc::channel();
    if let Some(stdout_pipe) = raw_child.stdout.take() {
        thread::spawn(move || {
            let mut reader = BufReader::new(stdout_pipe);
            let mut buf = Vec::new();
            let mut sent = false;
            loop {
                match reader.fill_buf() {
                    Ok([]) => {
                        if !sent {
                            if buf.last() == Some(&b'\r') {
                                buf.pop();
                            }
                            let msg = if buf.is_empty() {
                                CapturedOutput::Empty
                            } else {
                                CapturedOutput::Line(buf)
                            };
                            let _ = stdout_tx.send(msg);
                        }
                        break;
                    }
                    Ok(chunk) => {
                        let len = chunk.len();
                        if !sent {
                            if let Some(pos) = chunk.iter().position(|&b| b == b'\n') {
                                if buf.len() + pos > MAX_CLI_LINE_BYTES {
                                    let _ = stdout_tx.send(CapturedOutput::TooLong);
                                } else {
                                    buf.extend_from_slice(&chunk[..pos]);
                                    if buf.last() == Some(&b'\r') {
                                        buf.pop();
                                    }
                                    let _ = stdout_tx
                                        .send(CapturedOutput::Line(std::mem::take(&mut buf)));
                                }
                                sent = true;
                            } else if buf.len() + len > MAX_CLI_LINE_BYTES {
                                buf.clear();
                                let _ = stdout_tx.send(CapturedOutput::TooLong);
                                sent = true;
                            } else {
                                buf.extend_from_slice(chunk);
                            }
                        }
                        reader.consume(len);
                    }
                    Err(err) if err.kind() == ErrorKind::Interrupted => continue,
                    Err(_) => {
                        if !sent {
                            let _ = stdout_tx.send(CapturedOutput::Empty);
                        }
                        break;
                    }
                }
            }
        });
    } else {
        let _ = stdout_tx.send(CapturedOutput::Empty);
    }

    if let Some(payload) = stdin_payload
        && let Some(mut stdin) = raw_child.stdin.take()
    {
        thread::spawn(move || {
            let _ = stdin.write_all(&payload);
            let _ = stdin.flush();
        });
    }

    let mut child = if kind.killable_on_quit() {
        match registry.register_killable(raw_child) {
            Ok((id, slot)) => TrackedChild::Killable { registry, id, slot },
            Err(mut c) => {
                let _ = c.kill();
                let _ = c.wait();
                return Err(AgentError::new("shutting_down", "application is exiting"));
            }
        }
    } else {
        TrackedChild::Protected(Some(raw_child))
    };

    let deadline = Instant::now() + timeout;
    let mut stdout_msg: Option<CapturedOutput> = None;
    let mut stdout_disconnected = false;

    loop {
        if stdout_msg.is_none() && !stdout_disconnected {
            match stdout_rx.try_recv() {
                Ok(msg) => stdout_msg = Some(msg),
                Err(mpsc::TryRecvError::Disconnected) => stdout_disconnected = true,
                Err(mpsc::TryRecvError::Empty) => {}
            }
        }

        match child.try_wait() {
            ChildWaitOutcome::Exited(_status) => break,
            ChildWaitOutcome::KilledByShutdown => {
                return Err(AgentError::new("shutting_down", "application is exiting"));
            }
            ChildWaitOutcome::Running => {
                let now = Instant::now();
                if now >= deadline {
                    if child.kill_and_wait_for_timeout() {
                        return Err(AgentError::new("shutting_down", "application is exiting"));
                    }
                    return Err(AgentError::new(
                        "timeout",
                        format!("qspace-agent timed out after {}ms", timeout.as_millis()),
                    ));
                }
                let wait = POLL_INTERVAL.min(deadline - now);
                if stdout_msg.is_none() && !stdout_disconnected {
                    match stdout_rx.recv_timeout(wait) {
                        Ok(msg) => stdout_msg = Some(msg),
                        Err(RecvTimeoutError::Disconnected) => stdout_disconnected = true,
                        Err(RecvTimeoutError::Timeout) => {}
                    }
                } else {
                    thread::sleep(wait);
                }
            }
            ChildWaitOutcome::IoErr(err) => {
                return Err(AgentError::new(
                    "io_error",
                    format!("failed waiting for qspace-agent: {err}"),
                ));
            }
        }
    }

    if stdout_msg.is_none() && !stdout_disconnected {
        let remaining = deadline.saturating_duration_since(Instant::now());
        let grace = remaining.min(POST_EXIT_STDOUT_GRACE);
        if let Ok(msg) = stdout_rx.recv_timeout(grace) {
            stdout_msg = Some(msg);
        }
    }

    parse_cli_output(stdout_msg.unwrap_or(CapturedOutput::Empty), None)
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

    #[cfg(unix)]
    #[test]
    fn grandchild_inherits_stdin_and_stdout_on_timeout_sees_closed_ends() {
        let dir = tempdir().unwrap();
        let marker = dir.path().join("gc_timeout.txt");
        let bin = write_script(
            dir.path(),
            "qspace-agent",
            &format!(
                r#"#!/bin/sh
(
  trap '' PIPE
  sleep 0.35
  if ! printf 'probe\n' 2>/dev/null; then
    printf 'stdout_closed\n' >> "{0}"
  fi
  bytes=$(dd bs=65536 count=20 2>/dev/null | wc -c)
  printf 'stdin_eof:%s\n' "$bytes" >> "{0}"
) &
exec sleep 5
"#,
                marker.display()
            ),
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
        assert!(start.elapsed() < Duration::from_secs(1));

        let deadline = Instant::now() + Duration::from_secs(2);
        let content = loop {
            if let Ok(s) = fs::read_to_string(&marker)
                && s.contains("stdin_eof:")
            {
                break s;
            }
            assert!(
                Instant::now() < deadline,
                "grandchild never observed closed descriptors; marker={:?}",
                fs::read_to_string(&marker)
            );
            thread::sleep(Duration::from_millis(20));
        };
        assert!(
            content.contains("stdout_closed"),
            "parent kept stdout open after timeout: {content}"
        );
    }

    #[cfg(unix)]
    #[test]
    fn grandchild_inherits_stdin_and_stdout_on_early_exit_sees_closed_ends() {
        let dir = tempdir().unwrap();
        let marker = dir.path().join("gc_early.txt");
        let bin = write_script(
            dir.path(),
            "qspace-agent",
            &format!(
                r#"#!/bin/sh
(
  trap '' PIPE
  sleep 0.25
  if ! printf 'probe\n' 2>/dev/null; then
    printf 'stdout_closed\n' >> "{0}"
  fi
  bytes=$(dd bs=65536 count=20 2>/dev/null | wc -c)
  printf 'stdin_eof:%s\n' "$bytes" >> "{0}"
) &
printf '{{"ok":true,"node_id":"n1","name":"PC","root":"/x","socket":"/y","started":"detached"}}\n'
exit 0
"#,
                marker.display()
            ),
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
        let res = setup_with_bin(&bin, req, Duration::from_secs(5)).unwrap();
        assert_eq!(res.started, "detached");
        assert!(start.elapsed() < Duration::from_secs(1));

        let deadline = Instant::now() + Duration::from_secs(2);
        let content = loop {
            if let Ok(s) = fs::read_to_string(&marker)
                && s.contains("stdin_eof:")
            {
                break s;
            }
            assert!(
                Instant::now() < deadline,
                "grandchild never observed closed descriptors; marker={:?}",
                fs::read_to_string(&marker)
            );
            thread::sleep(Duration::from_millis(20));
        };
        assert!(
            content.contains("stdout_closed"),
            "parent kept stdout open after early exit: {content}"
        );
    }

    #[cfg(unix)]
    #[test]
    fn json_line_followed_by_more_output_and_nonzero_exit_is_parsed() {
        let dir = tempdir().unwrap();
        let bin = write_script(
            dir.path(),
            "qspace-agent",
            r#"#!/bin/sh
printf '{"ok":true,"version":"0.4.0","configured":false,"signed_in":false,"autostart":false,"running":false}\n'
dd if=/dev/zero bs=4096 count=64 2>/dev/null | tr '\0' 'x'
printf '\n'
exit 1
"#,
        );
        let res = info_with_bin(&bin, Duration::from_secs(5)).unwrap();
        assert_eq!(res.version, "0.4.0");
    }

    #[cfg(unix)]
    #[test]
    fn overlong_stdout_without_newline_returns_bad_reply() {
        let dir = tempdir().unwrap();
        let bin = write_script(
            dir.path(),
            "qspace-agent",
            r#"#!/bin/sh
dd if=/dev/zero bs=65536 count=132 2>/dev/null | tr '\0' 'a'
exit 0
"#,
        );
        let err = info_with_bin(&bin, Duration::from_secs(5)).unwrap_err();
        assert_eq!(err.code, "bad_reply");
    }

    #[cfg(unix)]
    #[test]
    fn multiline_non_json_stdout_returns_agent_too_old() {
        let dir = tempdir().unwrap();
        let bin = write_script(
            dir.path(),
            "qspace-agent",
            r#"#!/bin/sh
printf 'usage: qspace-agent <cmd>\n'
dd if=/dev/zero bs=4096 count=64 2>/dev/null | tr '\0' 'u'
printf '\n'
exit 2
"#,
        );
        let err = info_with_bin(&bin, Duration::from_secs(5)).unwrap_err();
        assert_eq!(err.code, "agent_too_old");
    }

    #[cfg(unix)]
    #[test]
    fn drain_stdout_bounded_stops_at_byte_budget_and_deadline() {
        let mut endless = std::io::repeat(b'x');
        let mut state = StdoutState::Reading(Vec::new());
        let mut eof = false;
        let mut scratch = [0u8; 8192];

        // Budget of 64 KiB stops immediately even with an infinite reader
        let limit = Instant::now() + Duration::from_secs(5);
        let progress = drain_stdout_bounded(
            &mut endless,
            &mut state,
            &mut eof,
            &mut scratch,
            limit,
            64 * 1024,
        );
        assert!(progress);
        assert!(!eof);
        match &state {
            StdoutState::Reading(buf) => assert_eq!(buf.len(), 64 * 1024),
            _ => panic!("expected Reading state with 64 KiB"),
        }

        // Already-expired deadline returns without reading
        let expired = Instant::now();
        let progress2 = drain_stdout_bounded(
            &mut endless,
            &mut state,
            &mut eof,
            &mut scratch,
            expired,
            64 * 1024,
        );
        assert!(!progress2);
    }

    #[cfg(unix)]
    #[test]
    fn endless_stdout_writer_without_newline_times_out_promptly() {
        let dir = tempdir().unwrap();
        let pid_file = dir.path().join("child.pid");
        let bin = write_script(
            dir.path(),
            "qspace-agent",
            &format!(
                r#"#!/bin/sh
echo $$ > "{}"
exec cat /dev/zero
"#,
                pid_file.display()
            ),
        );
        let start = Instant::now();
        let err = info_with_bin(&bin, Duration::from_millis(200)).unwrap_err();
        let elapsed = start.elapsed();
        assert!(
            err.code == "timeout" || err.code == "bad_reply",
            "expected timeout or bad_reply, got {err:?}"
        );
        assert!(
            elapsed < Duration::from_secs(1),
            "endless stdout writer hung for {elapsed:?}"
        );
        if let Ok(pid_str) = fs::read_to_string(&pid_file) {
            let pid = pid_str.trim();
            if !pid.is_empty() {
                assert!(
                    !Path::new(&format!("/proc/{pid}")).exists(),
                    "child process {pid} is still alive after timeout"
                );
            }
        }
    }

    #[cfg(unix)]
    #[test]
    fn grandchild_endless_stdout_after_json_line_returns_promptly() {
        let dir = tempdir().unwrap();
        let pid_file = dir.path().join("gc.pid");
        let bin = write_script(
            dir.path(),
            "qspace-agent",
            &format!(
                r#"#!/bin/sh
printf '{{"ok":true,"node_id":"n1","name":"PC","root":"/x","socket":"/y","started":"detached"}}\n'
(
  sh -c 'echo $$ > "{0}"; exec yes'
) &
sleep 0.03
exit 0
"#,
                pid_file.display()
            ),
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
        let elapsed = start.elapsed();
        assert_eq!(res.started, "detached");
        assert!(
            elapsed < Duration::from_secs(1),
            "endless grandchild writer stalled return for {elapsed:?}"
        );

        // Grandchild must terminate on its own via SIGPIPE/EPIPE once parent_stdout is dropped
        let wait_deadline = Instant::now() + Duration::from_secs(2);
        while Instant::now() < wait_deadline {
            if let Ok(pid_str) = fs::read_to_string(&pid_file) {
                let pid = pid_str.trim();
                if !pid.is_empty() && !Path::new(&format!("/proc/{pid}")).exists() {
                    return;
                }
            }
            thread::sleep(Duration::from_millis(20));
        }
        if let Ok(pid_str) = fs::read_to_string(&pid_file) {
            let pid = pid_str.trim();
            assert!(
                pid.is_empty() || !Path::new(&format!("/proc/{pid}")).exists(),
                "grandchild {pid} did not terminate via SIGPIPE"
            );
        }
    }

    #[cfg(unix)]
    #[test]
    fn endless_stdout_writer_does_not_starve_stdin_delivery() {
        let dir = tempdir().unwrap();
        let captured_stdin = dir.path().join("stdin.json");
        let bin = write_script(
            dir.path(),
            "qspace-agent",
            &format!(
                r#"#!/bin/sh
printf '{{"ok":true,"node_id":"n1","name":"PC","root":"/x","socket":"/y","started":"systemd","autostart":true}}\n'
(exec yes) &
writer_pid=$!
cat > "{}"
kill "$writer_pid" 2>/dev/null || true
exit 0
"#,
                captured_stdin.display()
            ),
        );
        let payload_root = "r".repeat(1024 * 1024);
        let req = SetupRequest {
            hub_url: "https://hub.example".into(),
            user_token: "tok_secret".into(),
            root: payload_root.clone(),
            name: None,
            mode: None,
            allow_existing: None,
            autostart: None,
        };
        let start = Instant::now();
        let res = setup_with_bin(&bin, req, Duration::from_secs(5)).unwrap();
        let elapsed = start.elapsed();
        assert_eq!(res.started, "systemd");
        assert!(res.autostart);
        assert!(
            elapsed < Duration::from_secs(2),
            "endless stdout writer starved stdin for {elapsed:?}"
        );
        let stdin_val: Value =
            serde_json::from_str(&fs::read_to_string(&captured_stdin).unwrap()).unwrap();
        assert_eq!(stdin_val["root"].as_str(), Some(payload_root.as_str()));
    }

    #[cfg(unix)]
    #[test]
    fn post_exit_drain_captures_buffered_reply_even_when_deadline_just_passed() {
        use std::io::Write;
        use std::os::unix::net::UnixStream;

        let (mut parent, mut child) = UnixStream::pair().unwrap();
        parent.set_nonblocking(true).unwrap();
        writeln!(
            child,
            r#"{{"ok":true,"version":"0.5.0","configured":false,"signed_in":false,"autostart":false,"running":false}}"#
        )
        .unwrap();
        drop(child);

        let mut scratch = [0u8; 8192];
        // Simulate child exiting in the final poll interval right as deadline expires.
        let expired_deadline = Instant::now();
        let captured = drain_post_exit_stdout(
            &mut parent,
            StdoutState::Reading(Vec::new()),
            false,
            &mut scratch,
            expired_deadline,
        );
        let parsed: AgentInfo = parse_cli_output(captured, None).unwrap();
        assert_eq!(parsed.version, "0.5.0");
    }

    #[cfg(unix)]
    #[test]
    fn kill_and_wait_killable_terminates_info_and_service_but_spares_setup() {
        let dir = tempdir().unwrap();
        let info_pid = dir.path().join("info.pid");
        let service_pid = dir.path().join("service.pid");
        let setup_started = dir.path().join("setup.started");

        let info_bin = write_script(
            dir.path(),
            "info-agent",
            &format!(
                r#"#!/bin/sh
echo $$ > "{}"
exec sleep 10
"#,
                info_pid.display()
            ),
        );
        let service_bin = write_script(
            dir.path(),
            "service-agent",
            &format!(
                r#"#!/bin/sh
echo $$ > "{}"
exec sleep 10
"#,
                service_pid.display()
            ),
        );
        let setup_bin = write_script(
            dir.path(),
            "setup-agent",
            &format!(
                r#"#!/bin/sh
touch "{}"
cat > /dev/null
sleep 0.25
printf '{{"ok":true,"node_id":"n1","name":"PC","root":"/x","socket":"/y","started":"systemd","autostart":true}}\n'
"#,
                setup_started.display()
            ),
        );

        let registry = Arc::new(ChildRegistry::new());
        let reg_info = Arc::clone(&registry);
        let reg_service = Arc::clone(&registry);
        let reg_setup = Arc::clone(&registry);

        let info_bin_t = info_bin.clone();
        let t_info = thread::spawn(move || {
            info_with_bin_in_registry(&info_bin_t, Duration::from_secs(10), &reg_info)
        });
        let t_service = thread::spawn(move || {
            service_with_bin_in_registry(
                &service_bin,
                ServiceAction::Start,
                Duration::from_secs(10),
                &reg_service,
            )
        });
        let t_setup = thread::spawn(move || {
            let req = SetupRequest {
                hub_url: "https://hub.example".into(),
                user_token: "tok".into(),
                root: "/x".into(),
                name: None,
                mode: None,
                allow_existing: None,
                autostart: None,
            };
            setup_with_bin_in_registry(&setup_bin, req, Duration::from_secs(10), &reg_setup)
        });

        let wait_deadline = Instant::now() + Duration::from_secs(2);
        while Instant::now() < wait_deadline {
            if info_pid.exists() && service_pid.exists() && setup_started.exists() {
                break;
            }
            thread::sleep(Duration::from_millis(10));
        }
        assert!(info_pid.exists(), "info child did not start");
        assert!(service_pid.exists(), "service child did not start");
        assert!(setup_started.exists(), "setup child did not start");

        let info_pid_val = fs::read_to_string(&info_pid).unwrap().trim().to_string();
        let service_pid_val = fs::read_to_string(&service_pid).unwrap().trim().to_string();

        registry.kill_and_wait_killable();

        // Both info and service children must already be dead and reaped.
        assert!(
            !Path::new(&format!("/proc/{info_pid_val}")).exists(),
            "info child {info_pid_val} still alive after kill_and_wait_killable"
        );
        assert!(
            !Path::new(&format!("/proc/{service_pid_val}")).exists(),
            "service child {service_pid_val} still alive after kill_and_wait_killable"
        );

        assert_eq!(t_info.join().unwrap().unwrap_err().code, "shutting_down");
        assert_eq!(t_service.join().unwrap().unwrap_err().code, "shutting_down");

        // Setup must NOT be killed and must finish cleanly.
        let setup_res = t_setup.join().unwrap().unwrap();
        assert_eq!(setup_res.node_id, "n1");

        // Subsequent info calls on the shutting-down registry fail immediately without spawning.
        assert_eq!(
            info_with_bin_in_registry(&info_bin, Duration::from_secs(10), &registry)
                .unwrap_err()
                .code,
            "shutting_down"
        );
    }

    #[cfg(unix)]
    #[test]
    fn logout_passes_yes_json_and_handles_old_binary_without_json() {
        let dir = tempdir().unwrap();
        let args_file = dir.path().join("logout_args.txt");

        let bin = write_script(
            dir.path(),
            "qspace-agent-logout",
            &format!(
                r#"#!/bin/sh
printf '%s\n' "$@" > "{}"
printf '{{"ok":true,"signed_in":false,"hub_notified":true}}\n'
"#,
                args_file.display()
            ),
        );

        let reg = ChildRegistry::new();
        let res = logout_with_bin_in_registry(&bin, Duration::from_secs(5), &reg).unwrap();
        assert!(!res.signed_in);
        assert!(res.hub_notified);
        assert_eq!(
            fs::read_to_string(&args_file).unwrap(),
            "logout\n--yes\n--json\n"
        );

        // Old binary that does not know `--json` writes an error to stderr and exits 2 with empty stdout.
        let old_bin = write_script(
            dir.path(),
            "qspace-agent-old",
            r#"#!/bin/sh
echo "error: unexpected argument '--json' found" >&2
exit 2
"#,
        );
        let err = logout_with_bin_in_registry(&old_bin, Duration::from_secs(5), &reg).unwrap_err();
        assert_eq!(err.code, "agent_too_old");

        // Old binary that prints plain text to stdout also maps to agent_too_old, never panics.
        let plain_bin = write_script(
            dir.path(),
            "qspace-agent-plain",
            r#"#!/bin/sh
echo "Logged out."
"#,
        );
        let err_plain =
            logout_with_bin_in_registry(&plain_bin, Duration::from_secs(5), &reg).unwrap_err();
        assert_eq!(err_plain.code, "agent_too_old");
    }
}
