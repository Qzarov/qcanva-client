use std::path::{Path, PathBuf};
use std::sync::{Arc, Condvar, Mutex};
use std::thread::JoinHandle;
use std::time::Duration;

use serde_json::Value;

use super::AgentError;

pub const REQUEST_TIMEOUT: Duration = Duration::from_secs(30);
pub const DEFAULT_READ_TIMEOUT: Duration = Duration::from_millis(200);
pub const DEFAULT_SNAPSHOT_FALLBACK_TIMEOUT: Duration = Duration::from_secs(1);

#[derive(Debug, Clone, PartialEq)]
pub enum WatchEvent {
    Connected(Value),
    Event(Value),
    Disconnected,
}

#[derive(Debug, Clone)]
pub struct WatchConfig {
    pub reconnect_delays: Vec<Duration>,
    pub read_timeout: Duration,
    pub snapshot_fallback_timeout: Duration,
}

impl Default for WatchConfig {
    fn default() -> Self {
        Self {
            reconnect_delays: vec![
                Duration::from_secs(1),
                Duration::from_secs(2),
                Duration::from_secs(5),
                Duration::from_secs(10),
            ],
            read_timeout: DEFAULT_READ_TIMEOUT,
            snapshot_fallback_timeout: DEFAULT_SNAPSHOT_FALLBACK_TIMEOUT,
        }
    }
}

pub struct WatchHandle {
    stop: Arc<(Mutex<bool>, Condvar)>,
    #[cfg(unix)]
    active_stream: Arc<Mutex<Option<std::os::unix::net::UnixStream>>>,
    thread: Option<JoinHandle<()>>,
}

#[cfg(all(test, unix))]
impl WatchHandle {
    fn active_stream_read_timeout(&self) -> Option<Option<Duration>> {
        self.active_stream
            .lock()
            .ok()
            .and_then(|guard| guard.as_ref().and_then(|s| s.read_timeout().ok()))
    }
}

impl Drop for WatchHandle {
    fn drop(&mut self) {
        let (lock, cvar) = &*self.stop;
        if let Ok(mut stopped) = lock.lock() {
            *stopped = true;
            cvar.notify_all();
        }
        #[cfg(unix)]
        if let Some(stream) = self
            .active_stream
            .lock()
            .ok()
            .and_then(|mut guard| guard.take())
        {
            let _ = stream.shutdown(std::net::Shutdown::Both);
        }
        if let Some(handle) = self.thread.take() {
            let _ = handle.join();
        }
    }
}

pub fn request(sock: &Path, req: &Value) -> Result<Value, AgentError> {
    request_with_timeout(sock, req, REQUEST_TIMEOUT)
}

pub fn request_with_feature_check(
    sock: &Path,
    required_feature: &str,
    req: &Value,
) -> Result<Value, AgentError> {
    request_with_feature_check_timeout(sock, required_feature, req, REQUEST_TIMEOUT)
}

pub fn watch<F>(sock: PathBuf, on: F) -> WatchHandle
where
    F: Fn(WatchEvent) + Send + 'static,
{
    watch_with_config(sock, WatchConfig::default(), on)
}

#[cfg(not(unix))]
pub fn request_with_timeout(
    _sock: &Path,
    _req: &Value,
    _timeout: Duration,
) -> Result<Value, AgentError> {
    Err(AgentError::new(
        "unsupported",
        "Unix control sockets are not supported on this platform",
    ))
}

#[cfg(not(unix))]
pub fn request_with_feature_check_timeout(
    _sock: &Path,
    _required_feature: &str,
    _req: &Value,
    _timeout: Duration,
) -> Result<Value, AgentError> {
    Err(AgentError::new(
        "unsupported",
        "Unix control sockets are not supported on this platform",
    ))
}

#[cfg(not(unix))]
pub fn watch_with_config<F>(_sock: PathBuf, _config: WatchConfig, on: F) -> WatchHandle
where
    F: Fn(WatchEvent) + Send + 'static,
{
    on(WatchEvent::Disconnected);
    WatchHandle {
        stop: Arc::new((Mutex::new(true), Condvar::new())),
        thread: None,
    }
}

#[cfg(unix)]
pub fn request_with_timeout(
    sock: &Path,
    req: &Value,
    timeout: Duration,
) -> Result<Value, AgentError> {
    unix_impl::request_with_timeout(sock, req, timeout)
}

#[cfg(unix)]
pub fn request_with_feature_check_timeout(
    sock: &Path,
    required_feature: &str,
    req: &Value,
    timeout: Duration,
) -> Result<Value, AgentError> {
    unix_impl::request_with_feature_check_timeout(sock, required_feature, req, timeout)
}

#[cfg(unix)]
pub fn watch_with_config<F>(sock: PathBuf, config: WatchConfig, on: F) -> WatchHandle
where
    F: Fn(WatchEvent) + Send + 'static,
{
    unix_impl::watch_with_config(sock, config, on)
}

#[cfg(unix)]
mod unix_impl {
    use super::*;
    use serde_json::json;
    use std::io::{self, BufRead, BufReader, ErrorKind, Write};
    use std::os::unix::net::UnixStream;
    use std::thread;
    use std::time::Instant;

    const ACK_TIMEOUT: Duration = Duration::from_secs(5);
    const FALLBACK_STATUS_TIMEOUT: Duration = Duration::from_secs(5);
    const MAX_LINE_BYTES: usize = 8 * 1024 * 1024;

    pub(super) fn request_with_timeout(
        sock: &Path,
        req: &Value,
        timeout: Duration,
    ) -> Result<Value, AgentError> {
        let io_slice = timeout.min(DEFAULT_READ_TIMEOUT);
        request_inner(sock, req, timeout, None, io_slice)
    }

    pub(super) fn request_with_feature_check_timeout(
        sock: &Path,
        required_feature: &str,
        req: &Value,
        timeout: Duration,
    ) -> Result<Value, AgentError> {
        let io_slice = timeout.min(DEFAULT_READ_TIMEOUT);
        let deadline = Instant::now() + timeout;
        let mut reader = connect_socket(sock, io_slice)?;
        let status = send_and_recv(&mut reader, &json!({ "cmd": "status" }), None, deadline)?;
        if !status_has_feature(&status, required_feature) {
            return Err(AgentError::new(
                "agent_too_old",
                format!("qspace-agent does not support '{required_feature}' feature"),
            ));
        }
        send_and_recv(&mut reader, req, None, deadline)
    }

    fn status_has_feature(status: &Value, feature: &str) -> bool {
        let obj = status
            .get("status")
            .filter(|v| v.is_object())
            .unwrap_or(status);
        obj.get("features")
            .and_then(Value::as_array)
            .is_some_and(|arr| arr.iter().any(|v| v.as_str() == Some(feature)))
    }

    fn connect_socket(sock: &Path, io_slice: Duration) -> Result<BufReader<UnixStream>, AgentError> {
        let stream = UnixStream::connect(sock).map_err(|err| match err.kind() {
            ErrorKind::NotFound | ErrorKind::ConnectionRefused => {
                AgentError::new("not_running", "qspace-agent service is not running")
            }
            _ => AgentError::new("io_error", format!("failed to connect to service: {err}")),
        })?;

        let slice = io_slice.max(Duration::from_millis(1));
        stream.set_read_timeout(Some(slice)).map_err(|err| {
            AgentError::new("io_error", format!("set_read_timeout failed: {err}"))
        })?;
        stream.set_write_timeout(Some(slice)).map_err(|err| {
            AgentError::new("io_error", format!("set_write_timeout failed: {err}"))
        })?;

        Ok(BufReader::new(stream))
    }

    fn send_and_recv(
        reader: &mut BufReader<UnixStream>,
        req: &Value,
        stop: Option<&(Mutex<bool>, Condvar)>,
        deadline: Instant,
    ) -> Result<Value, AgentError> {
        let mut line = serde_json::to_string(req)
            .map_err(|err| AgentError::new("invalid_request", format!("serialize error: {err}")))?;
        line.push('\n');

        write_all_interruptible(reader.get_mut(), line.as_bytes(), stop, deadline).map_err(
            |err| match err {
                WriteErr::Stopped => AgentError::new("stopped", "request cancelled"),
                WriteErr::TimedOut => {
                    AgentError::new("timeout", "request to qspace-agent service timed out")
                }
                WriteErr::Io(e) => map_io_err(e),
            },
        )?;

        let bytes = match read_line_bytes(reader, stop, Some(deadline)) {
            LineRead::Line(b) => b,
            LineRead::TooLong => {
                return Err(AgentError::new(
                    "bad_reply",
                    "service reply exceeded 8 MiB line limit",
                ));
            }
            LineRead::TimedOut => {
                return Err(AgentError::new(
                    "timeout",
                    "request to qspace-agent service timed out",
                ));
            }
            LineRead::Stopped => {
                return Err(AgentError::new("stopped", "request cancelled"));
            }
            LineRead::Eof => {
                return Err(AgentError::new("io_error", "unexpected EOF from service"));
            }
            LineRead::Error(err) => return Err(map_io_err(err)),
        };

        let text = String::from_utf8(bytes)
            .map_err(|_| AgentError::new("bad_reply", "service reply is not valid UTF-8"))?;

        let val: Value = serde_json::from_str(text.trim())
            .map_err(|err| AgentError::new("bad_reply", format!("invalid JSON reply: {err}")))?;

        if val.get("ok").and_then(Value::as_bool) == Some(false) {
            let code = val
                .get("code")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("service_error");
            let msg = val
                .get("error")
                .and_then(Value::as_str)
                .unwrap_or("service returned an error");
            let files = val.get("files").and_then(Value::as_u64);
            return Err(AgentError::with_files(code, msg, files));
        }

        Ok(val)
    }

    fn request_inner(
        sock: &Path,
        req: &Value,
        timeout: Duration,
        stop: Option<&(Mutex<bool>, Condvar)>,
        io_slice: Duration,
    ) -> Result<Value, AgentError> {
        let deadline = Instant::now() + timeout;
        let mut reader = connect_socket(sock, io_slice)?;
        send_and_recv(&mut reader, req, stop, deadline)
    }

    pub(super) fn watch_with_config<F>(sock: PathBuf, config: WatchConfig, on: F) -> WatchHandle
    where
        F: Fn(WatchEvent) + Send + 'static,
    {
        let stop = Arc::new((Mutex::new(false), Condvar::new()));
        let stop_bg = Arc::clone(&stop);
        let active_stream = Arc::new(Mutex::new(None));
        let active_stream_bg = Arc::clone(&active_stream);

        let handle = thread::spawn(move || {
            watch_loop(&sock, &config, &stop_bg, &active_stream_bg, &on);
        });

        WatchHandle {
            stop,
            active_stream,
            thread: Some(handle),
        }
    }

    struct ActiveStreamGuard<'a>(&'a Mutex<Option<UnixStream>>);

    impl Drop for ActiveStreamGuard<'_> {
        fn drop(&mut self) {
            if let Ok(mut guard) = self.0.lock() {
                *guard = None;
            }
        }
    }

    fn watch_loop<F>(
        sock: &Path,
        config: &WatchConfig,
        stop: &(Mutex<bool>, Condvar),
        active_stream: &Mutex<Option<UnixStream>>,
        on: &F,
    ) where
        F: Fn(WatchEvent),
    {
        let mut disconnected_emitted = false;
        let mut delay_idx: usize = 0;

        while !is_stopped(stop) {
            let connected_in_session = run_session(sock, config, stop, active_stream, on);
            if is_stopped(stop) {
                break;
            }

            if connected_in_session {
                disconnected_emitted = false;
                delay_idx = 0;
            }

            if !disconnected_emitted {
                on(WatchEvent::Disconnected);
                disconnected_emitted = true;
            }

            let delay = config
                .reconnect_delays
                .get(delay_idx)
                .or_else(|| config.reconnect_delays.last())
                .copied()
                .unwrap_or_else(|| Duration::from_secs(1));

            if delay_idx + 1 < config.reconnect_delays.len() {
                delay_idx += 1;
            }

            if wait_or_stop(stop, delay) {
                break;
            }
        }
    }

    /// Runs a single subscribe session. Returns `true` if `WatchEvent::Connected` was emitted.
    fn run_session<F>(
        sock: &Path,
        config: &WatchConfig,
        stop: &(Mutex<bool>, Condvar),
        active_stream: &Mutex<Option<UnixStream>>,
        on: &F,
    ) -> bool
    where
        F: Fn(WatchEvent),
    {
        let Ok(mut stream) = UnixStream::connect(sock) else {
            return false;
        };

        let Ok(cloned) = stream.try_clone() else {
            return false;
        };
        if let Ok(mut guard) = active_stream.lock() {
            *guard = Some(cloned);
        } else {
            return false;
        }
        let _active_guard = ActiveStreamGuard(active_stream);
        if is_stopped(stop) {
            return false;
        }

        let slice = config.read_timeout.max(Duration::from_millis(1));
        if stream.set_read_timeout(Some(slice)).is_err()
            || stream.set_write_timeout(Some(slice)).is_err()
        {
            return false;
        }

        let sub_req = "{\"cmd\":\"subscribe\",\"snapshot\":true}\n";
        let handshake_deadline = Instant::now() + ACK_TIMEOUT;
        if write_all_interruptible(
            &mut stream,
            sub_req.as_bytes(),
            Some(stop),
            handshake_deadline,
        )
        .is_err()
        {
            return false;
        }

        let mut reader = BufReader::new(stream);

        // Line 1: acknowledgement
        let ack_bytes = match read_line_bytes(&mut reader, Some(stop), Some(handshake_deadline)) {
            LineRead::Line(b) => b,
            _ => return false,
        };
        let Ok(ack_text) = String::from_utf8(ack_bytes) else {
            return false;
        };
        let Ok(ack_val) = serde_json::from_str::<Value>(ack_text.trim()) else {
            return false;
        };
        if ack_val.get("ok").and_then(Value::as_bool) != Some(true)
            || ack_val.get("subscribed").and_then(Value::as_bool) != Some(true)
        {
            return false;
        }

        // Line 2: snapshot or fallback for older services
        let snapshot_deadline = Instant::now() + config.snapshot_fallback_timeout;
        let mut pending_event: Option<Value> = None;

        let snapshot = loop {
            match read_line_bytes(&mut reader, Some(stop), Some(snapshot_deadline)) {
                LineRead::Line(bytes) => {
                    let Ok(text) = String::from_utf8(bytes) else {
                        continue;
                    };
                    let trimmed = text.trim();
                    if trimmed.is_empty() {
                        continue;
                    }
                    let Ok(val) = serde_json::from_str::<Value>(trimmed) else {
                        // Skip unparsable event lines, do not disconnect
                        continue;
                    };
                    if val.get("event").and_then(Value::as_str) == Some("status") {
                        let status = val.get("status").cloned().unwrap_or(val);
                        break status;
                    }
                    // Older service sent a regular event without a snapshot
                    pending_event = Some(val);
                    match fetch_fallback_status(sock, stop, slice) {
                        Ok(status) => break status,
                        Err(_) => return false,
                    }
                }
                LineRead::TooLong => continue,
                LineRead::TimedOut => match fetch_fallback_status(sock, stop, slice) {
                    Ok(status) => break status,
                    Err(_) => return false,
                },
                LineRead::Stopped | LineRead::Eof | LineRead::Error(_) => return false,
            }
        };

        if is_stopped(stop) {
            return false;
        }

        on(WatchEvent::Connected(snapshot));
        if let Some(ev) = pending_event {
            on(WatchEvent::Event(ev));
        }

        // Switch to blocking read (0 Hz idle wake-ups); WatchHandle::drop unblocks
        // us immediately via `shutdown(Shutdown::Both)` on the cloned stream.
        if reader.get_ref().set_read_timeout(None).is_err() {
            return true;
        }

        // Steady-state event loop
        loop {
            match read_line_bytes(&mut reader, Some(stop), None) {
                LineRead::Line(bytes) => {
                    let Ok(text) = String::from_utf8(bytes) else {
                        continue;
                    };
                    let trimmed = text.trim();
                    if trimmed.is_empty() {
                        continue;
                    }
                    if let Ok(val) = serde_json::from_str::<Value>(trimmed) {
                        on(WatchEvent::Event(val));
                    }
                }
                LineRead::TooLong => continue,
                LineRead::Stopped | LineRead::Eof | LineRead::Error(_) | LineRead::TimedOut => {
                    break;
                }
            }
        }

        true
    }

    fn fetch_fallback_status(
        sock: &Path,
        stop: &(Mutex<bool>, Condvar),
        io_slice: Duration,
    ) -> Result<Value, AgentError> {
        let reply = request_inner(
            sock,
            &json!({"cmd": "status"}),
            FALLBACK_STATUS_TIMEOUT,
            Some(stop),
            io_slice,
        )?;
        if let Some(status) = reply.get("status")
            && status.is_object()
        {
            return Ok(status.clone());
        }
        Ok(reply)
    }

    enum WriteErr {
        Stopped,
        TimedOut,
        Io(io::Error),
    }

    fn write_all_interruptible(
        stream: &mut UnixStream,
        mut data: &[u8],
        stop: Option<&(Mutex<bool>, Condvar)>,
        deadline: Instant,
    ) -> Result<(), WriteErr> {
        while !data.is_empty() {
            if stop.is_some_and(is_stopped) {
                return Err(WriteErr::Stopped);
            }
            if Instant::now() >= deadline {
                return Err(WriteErr::TimedOut);
            }
            match stream.write(data) {
                Ok(0) => {
                    return Err(WriteErr::Io(io::Error::new(
                        ErrorKind::WriteZero,
                        "failed to write to service socket",
                    )));
                }
                Ok(n) => data = &data[n..],
                Err(err)
                    if matches!(
                        err.kind(),
                        ErrorKind::WouldBlock | ErrorKind::TimedOut | ErrorKind::Interrupted
                    ) =>
                {
                    continue;
                }
                Err(err) => return Err(WriteErr::Io(err)),
            }
        }
        loop {
            if stop.is_some_and(is_stopped) {
                return Err(WriteErr::Stopped);
            }
            if Instant::now() >= deadline {
                return Err(WriteErr::TimedOut);
            }
            match stream.flush() {
                Ok(()) => return Ok(()),
                Err(err)
                    if matches!(
                        err.kind(),
                        ErrorKind::WouldBlock | ErrorKind::TimedOut | ErrorKind::Interrupted
                    ) =>
                {
                    continue;
                }
                Err(err) => return Err(WriteErr::Io(err)),
            }
        }
    }

    enum LineRead {
        Line(Vec<u8>),
        TooLong,
        Eof,
        Stopped,
        TimedOut,
        Error(io::Error),
    }

    /// Reads one raw byte line (up to `\n` or EOF), bounded at `MAX_LINE_BYTES`.
    /// UTF-8 decoding is deferred to the caller so read timeouts mid-character lose nothing.
    fn read_line_bytes(
        reader: &mut BufReader<UnixStream>,
        stop: Option<&(Mutex<bool>, Condvar)>,
        deadline: Option<Instant>,
    ) -> LineRead {
        let mut buf = Vec::new();
        let mut discarding = false;

        loop {
            if stop.is_some_and(is_stopped) {
                return LineRead::Stopped;
            }
            if let Some(d) = deadline
                && Instant::now() >= d
            {
                return LineRead::TimedOut;
            }

            match reader.fill_buf() {
                Ok([]) => {
                    if discarding {
                        return LineRead::TooLong;
                    }
                    if buf.is_empty() {
                        return LineRead::Eof;
                    }
                    if buf.last() == Some(&b'\r') {
                        buf.pop();
                    }
                    return LineRead::Line(buf);
                }
                Ok(chunk) => {
                    if discarding {
                        if let Some(pos) = chunk.iter().position(|&b| b == b'\n') {
                            reader.consume(pos + 1);
                            return LineRead::TooLong;
                        }
                        let len = chunk.len();
                        reader.consume(len);
                        continue;
                    }

                    if let Some(pos) = chunk.iter().position(|&b| b == b'\n') {
                        if buf.len() + pos > MAX_LINE_BYTES {
                            reader.consume(pos + 1);
                            return LineRead::TooLong;
                        }
                        buf.extend_from_slice(&chunk[..pos]);
                        reader.consume(pos + 1);
                        if buf.last() == Some(&b'\r') {
                            buf.pop();
                        }
                        return LineRead::Line(buf);
                    }

                    if buf.len() + chunk.len() > MAX_LINE_BYTES {
                        buf.clear();
                        buf.shrink_to_fit();
                        discarding = true;
                        let len = chunk.len();
                        reader.consume(len);
                        continue;
                    }

                    buf.extend_from_slice(chunk);
                    let len = chunk.len();
                    reader.consume(len);
                }
                Err(err)
                    if matches!(
                        err.kind(),
                        ErrorKind::WouldBlock | ErrorKind::TimedOut | ErrorKind::Interrupted
                    ) =>
                {
                    continue;
                }
                Err(err) => return LineRead::Error(err),
            }
        }
    }

    fn is_stopped(stop: &(Mutex<bool>, Condvar)) -> bool {
        stop.0.lock().map(|g| *g).unwrap_or(true)
    }

    fn wait_or_stop(stop: &(Mutex<bool>, Condvar), duration: Duration) -> bool {
        let (lock, cvar) = stop;
        let Ok(guard) = lock.lock() else {
            return true;
        };
        if *guard {
            return true;
        }
        let Ok((guard, _)) = cvar.wait_timeout_while(guard, duration, |stopped| !*stopped) else {
            return true;
        };
        *guard
    }

    fn map_io_err(err: io::Error) -> AgentError {
        match err.kind() {
            ErrorKind::WouldBlock | ErrorKind::TimedOut => {
                AgentError::new("timeout", "request to qspace-agent service timed out")
            }
            _ => AgentError::new("io_error", format!("service I/O error: {err}")),
        }
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use serde_json::json;
    use std::io::{BufRead, BufReader, Write};
    use std::os::unix::net::UnixListener;
    use std::sync::mpsc;
    use std::thread;
    use std::time::Instant;
    use tempfile::tempdir;

    fn fast_config() -> WatchConfig {
        WatchConfig {
            reconnect_delays: vec![
                Duration::from_millis(20),
                Duration::from_millis(40),
                Duration::from_millis(60),
            ],
            read_timeout: Duration::from_millis(50),
            snapshot_fallback_timeout: Duration::from_millis(120),
        }
    }

    #[test]
    fn request_returns_reply() {
        let dir = tempdir().unwrap();
        let sock = dir.path().join("agent.sock");
        let listener = UnixListener::bind(&sock).unwrap();

        let srv = thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut line = String::new();
            BufReader::new(stream.try_clone().unwrap())
                .read_line(&mut line)
                .unwrap();
            let req: Value = serde_json::from_str(&line).unwrap();
            assert_eq!(req["cmd"], "status");
            writeln!(stream, r#"{{"ok":true,"state":"idle"}}"#).unwrap();
        });

        let reply = request(&sock, &json!({"cmd": "status"})).unwrap();
        assert_eq!(reply["ok"], true);
        assert_eq!(reply["state"], "idle");
        srv.join().unwrap();
    }

    #[test]
    fn request_ok_false_returns_service_error() {
        let dir = tempdir().unwrap();
        let sock = dir.path().join("agent.sock");
        let listener = UnixListener::bind(&sock).unwrap();

        let srv = thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut line = String::new();
            BufReader::new(stream.try_clone().unwrap())
                .read_line(&mut line)
                .unwrap();
            writeln!(stream, r#"{{"ok":false,"error":"unknown command"}}"#).unwrap();
        });

        let err = request(&sock, &json!({"cmd": "nope"})).unwrap_err();
        assert_eq!(err.code, "service_error");
        assert_eq!(err.message, "unknown command");
        srv.join().unwrap();
    }

    #[test]
    fn request_preserves_service_error_code() {
        let dir = tempdir().unwrap();
        let sock = dir.path().join("agent-code.sock");
        let listener = UnixListener::bind(&sock).unwrap();

        let srv = thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut line = String::new();
            BufReader::new(stream.try_clone().unwrap())
                .read_line(&mut line)
                .unwrap();
            writeln!(
                stream,
                r#"{{"ok":false,"code":"stale_pause","error":"pause id does not match"}}"#
            )
            .unwrap();
        });

        let err = request(&sock, &json!({"cmd": "resume", "confirm": "old"})).unwrap_err();
        assert_eq!(err.code, "stale_pause");
        assert_eq!(err.message, "pause id does not match");
        srv.join().unwrap();
    }

    #[test]
    fn request_with_feature_check_uses_same_connection_and_gates_missing_feature() {
        let dir = tempdir().unwrap();

        // 1. Service with "pause" feature receives status and follow-up command on ONE connection.
        let sock_ok = dir.path().join("feat-ok.sock");
        let l_ok = UnixListener::bind(&sock_ok).unwrap();
        let srv_ok = thread::spawn(move || {
            let (stream, _) = l_ok.accept().unwrap();
            let mut reader = BufReader::new(stream.try_clone().unwrap());
            let mut writer = stream;
            let mut line = String::new();
            reader.read_line(&mut line).unwrap();
            assert_eq!(
                serde_json::from_str::<Value>(&line).unwrap()["cmd"],
                "status"
            );
            writeln!(
                writer,
                r#"{{"ok":true,"protocol":1,"features":["subscriptions","snapshot","pause"]}}"#
            )
            .unwrap();

            line.clear();
            reader.read_line(&mut line).unwrap();
            let req: Value = serde_json::from_str(&line).unwrap();
            assert_eq!(req, json!({ "cmd": "restore_missing", "pause_id": "id-1" }));
            writeln!(writer, r#"{{"ok":true,"files":5}}"#).unwrap();

            // Must not open a second connection.
            l_ok.set_nonblocking(true).unwrap();
            thread::sleep(Duration::from_millis(30));
            assert!(l_ok.accept().is_err());
        });

        let res = request_with_feature_check(
            &sock_ok,
            "pause",
            &json!({ "cmd": "restore_missing", "pause_id": "id-1" }),
        )
        .unwrap();
        assert_eq!(res["files"], 5);
        srv_ok.join().unwrap();

        // 2. Service without "pause" receives ONLY status and nothing else; returns agent_too_old.
        let sock_old = dir.path().join("feat-old.sock");
        let l_old = UnixListener::bind(&sock_old).unwrap();
        let srv_old = thread::spawn(move || {
            let (stream, _) = l_old.accept().unwrap();
            let mut reader = BufReader::new(stream.try_clone().unwrap());
            let mut writer = stream;
            let mut line = String::new();
            reader.read_line(&mut line).unwrap();
            assert_eq!(
                serde_json::from_str::<Value>(&line).unwrap()["cmd"],
                "status"
            );
            writeln!(
                writer,
                r#"{{"ok":true,"protocol":1,"features":["subscriptions","snapshot"]}}"#
            )
            .unwrap();

            // Client must close without writing a second line.
            line.clear();
            let n = reader.read_line(&mut line).unwrap();
            assert_eq!(n, 0, "expected EOF without second request, got: {line}");
        });

        let err = request_with_feature_check(
            &sock_old,
            "pause",
            &json!({ "cmd": "resume", "confirm": "id-1" }),
        )
        .unwrap_err();
        assert_eq!(err.code, "agent_too_old");
        srv_old.join().unwrap();
    }

    #[test]
    fn request_missing_socket_returns_not_running() {
        let dir = tempdir().unwrap();
        let sock = dir.path().join("missing.sock");
        let err = request(&sock, &json!({"cmd": "status"})).unwrap_err();
        assert_eq!(err.code, "not_running");
    }

    #[test]
    fn request_timeout_returns_timeout() {
        let dir = tempdir().unwrap();
        let sock = dir.path().join("hang.sock");
        let listener = UnixListener::bind(&sock).unwrap();

        let srv = thread::spawn(move || {
            let (_stream, _) = listener.accept().unwrap();
            thread::sleep(Duration::from_millis(400));
        });

        let err = request_with_timeout(&sock, &json!({"cmd": "status"}), Duration::from_millis(80))
            .unwrap_err();
        assert_eq!(err.code, "timeout");
        srv.join().unwrap();
    }

    #[test]
    fn watch_receives_snapshot_skips_garbage_and_receives_events() {
        let dir = tempdir().unwrap();
        let sock = dir.path().join("watch.sock");
        let listener = UnixListener::bind(&sock).unwrap();

        let srv = thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut line = String::new();
            BufReader::new(stream.try_clone().unwrap())
                .read_line(&mut line)
                .unwrap();
            let req: Value = serde_json::from_str(&line).unwrap();
            assert_eq!(req["cmd"], "subscribe");
            assert_eq!(req["snapshot"], true);

            writeln!(stream, r#"{{"ok":true,"subscribed":true,"protocol":1}}"#).unwrap();
            writeln!(
                stream,
                r#"{{"event":"status","status":{{"state":"idle"}}}}"#
            )
            .unwrap();
            writeln!(stream, "this is not valid json").unwrap();
            writeln!(stream, r#"{{"event":"cycle_started"}}"#).unwrap();
            thread::sleep(Duration::from_millis(300));
        });

        let (tx, rx) = mpsc::channel();
        let handle = watch_with_config(sock, fast_config(), move |ev| {
            let _ = tx.send(ev);
        });

        let first = rx.recv_timeout(Duration::from_secs(2)).unwrap();
        assert_eq!(first, WatchEvent::Connected(json!({"state": "idle"})));

        let second = rx.recv_timeout(Duration::from_secs(2)).unwrap();
        assert_eq!(second, WatchEvent::Event(json!({"event": "cycle_started"})));

        drop(handle);
        srv.join().unwrap();
    }

    #[test]
    fn watch_reconnects_after_close_and_emits_disconnected_once_per_loss() {
        let dir = tempdir().unwrap();
        let sock = dir.path().join("reconnect.sock");
        let listener = UnixListener::bind(&sock).unwrap();

        let srv = thread::spawn(move || {
            // Connection 1: send snapshot then close
            let (mut s1, _) = listener.accept().unwrap();
            let mut line = String::new();
            BufReader::new(s1.try_clone().unwrap())
                .read_line(&mut line)
                .unwrap();
            writeln!(s1, r#"{{"ok":true,"subscribed":true,"protocol":1}}"#).unwrap();
            writeln!(s1, r#"{{"event":"status","status":{{"seq":1}}}}"#).unwrap();
            drop(s1);

            // Connection 2: send snapshot and keep open briefly
            let (mut s2, _) = listener.accept().unwrap();
            line.clear();
            BufReader::new(s2.try_clone().unwrap())
                .read_line(&mut line)
                .unwrap();
            writeln!(s2, r#"{{"ok":true,"subscribed":true,"protocol":1}}"#).unwrap();
            writeln!(s2, r#"{{"event":"status","status":{{"seq":2}}}}"#).unwrap();
            thread::sleep(Duration::from_millis(300));
        });

        let (tx, rx) = mpsc::channel();
        let handle = watch_with_config(sock, fast_config(), move |ev| {
            let _ = tx.send(ev);
        });

        assert_eq!(
            rx.recv_timeout(Duration::from_secs(2)).unwrap(),
            WatchEvent::Connected(json!({"seq": 1}))
        );
        assert_eq!(
            rx.recv_timeout(Duration::from_secs(2)).unwrap(),
            WatchEvent::Disconnected
        );
        assert_eq!(
            rx.recv_timeout(Duration::from_secs(2)).unwrap(),
            WatchEvent::Connected(json!({"seq": 2}))
        );

        drop(handle);
        srv.join().unwrap();
    }

    #[test]
    fn watch_emits_disconnected_once_when_service_absent() {
        let dir = tempdir().unwrap();
        let sock = dir.path().join("absent.sock");

        let (tx, rx) = mpsc::channel();
        let handle = watch_with_config(sock, fast_config(), move |ev| {
            let _ = tx.send(ev);
        });

        assert_eq!(
            rx.recv_timeout(Duration::from_secs(2)).unwrap(),
            WatchEvent::Disconnected
        );
        // Should not emit a second Disconnected while still absent
        assert!(rx.recv_timeout(Duration::from_millis(150)).is_err());

        drop(handle);
    }

    #[test]
    fn watch_older_service_fallback_on_timeout() {
        let dir = tempdir().unwrap();
        let sock = dir.path().join("old_timeout.sock");
        let listener = UnixListener::bind(&sock).unwrap();

        let srv = thread::spawn(move || {
            // Conn 1: subscribe ack only, no snapshot
            let (mut s1, _) = listener.accept().unwrap();
            let mut line = String::new();
            BufReader::new(s1.try_clone().unwrap())
                .read_line(&mut line)
                .unwrap();
            writeln!(s1, r#"{{"ok":true,"subscribed":true,"protocol":1}}"#).unwrap();

            // Conn 2: fallback status request
            let (mut s2, _) = listener.accept().unwrap();
            line.clear();
            BufReader::new(s2.try_clone().unwrap())
                .read_line(&mut line)
                .unwrap();
            let req: Value = serde_json::from_str(&line).unwrap();
            assert_eq!(req["cmd"], "status");
            writeln!(s2, r#"{{"ok":true,"state":"paused"}}"#).unwrap();
            drop(s2);

            // Then send an event on conn 1
            writeln!(s1, r#"{{"event":"resumed"}}"#).unwrap();
            thread::sleep(Duration::from_millis(300));
        });

        let (tx, rx) = mpsc::channel();
        let handle = watch_with_config(sock, fast_config(), move |ev| {
            let _ = tx.send(ev);
        });

        let first = rx.recv_timeout(Duration::from_secs(2)).unwrap();
        assert_eq!(
            first,
            WatchEvent::Connected(json!({"ok": true, "state": "paused"}))
        );
        let second = rx.recv_timeout(Duration::from_secs(2)).unwrap();
        assert_eq!(second, WatchEvent::Event(json!({"event": "resumed"})));

        drop(handle);
        srv.join().unwrap();
    }

    #[test]
    fn watch_older_service_fallback_when_first_line_is_event() {
        let dir = tempdir().unwrap();
        let sock = dir.path().join("old_event.sock");
        let listener = UnixListener::bind(&sock).unwrap();

        let srv = thread::spawn(move || {
            let (mut s1, _) = listener.accept().unwrap();
            let mut line = String::new();
            BufReader::new(s1.try_clone().unwrap())
                .read_line(&mut line)
                .unwrap();
            writeln!(s1, r#"{{"ok":true,"subscribed":true,"protocol":1}}"#).unwrap();
            writeln!(s1, r#"{{"event":"cycle_started"}}"#).unwrap();

            let (mut s2, _) = listener.accept().unwrap();
            line.clear();
            BufReader::new(s2.try_clone().unwrap())
                .read_line(&mut line)
                .unwrap();
            let req: Value = serde_json::from_str(&line).unwrap();
            assert_eq!(req["cmd"], "status");
            writeln!(s2, r#"{{"ok":true,"status":{{"state":"syncing"}}}}"#).unwrap();
            drop(s2);

            thread::sleep(Duration::from_millis(300));
        });

        let (tx, rx) = mpsc::channel();
        let handle = watch_with_config(sock, fast_config(), move |ev| {
            let _ = tx.send(ev);
        });

        assert_eq!(
            rx.recv_timeout(Duration::from_secs(2)).unwrap(),
            WatchEvent::Connected(json!({"state": "syncing"}))
        );
        assert_eq!(
            rx.recv_timeout(Duration::from_secs(2)).unwrap(),
            WatchEvent::Event(json!({"event": "cycle_started"}))
        );

        drop(handle);
        srv.join().unwrap();
    }

    #[test]
    fn watch_drop_stops_within_500ms_while_blocked_in_read() {
        let dir = tempdir().unwrap();
        let sock = dir.path().join("block.sock");
        let listener = UnixListener::bind(&sock).unwrap();

        let (srv_done_tx, srv_done_rx) = mpsc::channel();
        let srv = thread::spawn(move || {
            let (mut s1, _) = listener.accept().unwrap();
            let mut line = String::new();
            BufReader::new(s1.try_clone().unwrap())
                .read_line(&mut line)
                .unwrap();
            writeln!(s1, r#"{{"ok":true,"subscribed":true,"protocol":1}}"#).unwrap();
            writeln!(s1, r#"{{"event":"status","status":{{"state":"idle"}}}}"#).unwrap();
            let _ = srv_done_rx.recv_timeout(Duration::from_secs(5));
        });

        let (tx, rx) = mpsc::channel();
        let handle = watch_with_config(sock, WatchConfig::default(), move |ev| {
            let _ = tx.send(ev);
        });

        assert_eq!(
            rx.recv_timeout(Duration::from_secs(2)).unwrap(),
            WatchEvent::Connected(json!({"state": "idle"}))
        );

        let start = Instant::now();
        drop(handle);
        let elapsed = start.elapsed();
        assert!(
            elapsed < Duration::from_millis(500),
            "WatchHandle::drop took {elapsed:?}, expected < 500ms"
        );

        let _ = srv_done_tx.send(());
        srv.join().unwrap();
    }

    #[test]
    fn watch_steady_state_wakes_immediately_on_drop_even_with_long_read_timeout() {
        let dir = tempdir().unwrap();
        let sock = dir.path().join("long_timeout.sock");
        let listener = UnixListener::bind(&sock).unwrap();

        let (srv_done_tx, srv_done_rx) = mpsc::channel();
        let srv = thread::spawn(move || {
            let (mut s1, _) = listener.accept().unwrap();
            let mut line = String::new();
            BufReader::new(s1.try_clone().unwrap())
                .read_line(&mut line)
                .unwrap();
            writeln!(s1, r#"{{"ok":true,"subscribed":true,"protocol":1}}"#).unwrap();
            writeln!(s1, r#"{{"event":"status","status":{{"state":"idle"}}}}"#).unwrap();
            let _ = srv_done_rx.recv_timeout(Duration::from_secs(5));
        });

        let cfg = WatchConfig {
            reconnect_delays: vec![Duration::from_millis(20)],
            read_timeout: Duration::from_secs(10),
            snapshot_fallback_timeout: Duration::from_millis(120),
        };
        let (tx, rx) = mpsc::channel();
        let handle = watch_with_config(sock, cfg, move |ev| {
            let _ = tx.send(ev);
        });

        assert_eq!(
            rx.recv_timeout(Duration::from_secs(2)).unwrap(),
            WatchEvent::Connected(json!({"state": "idle"}))
        );
        // Give the watcher thread a moment to enter steady-state blocking read.
        thread::sleep(Duration::from_millis(30));
        assert_eq!(
            handle.active_stream_read_timeout(),
            Some(None),
            "steady-state watch stream must clear SO_RCVTIMEO to avoid idle wake-ups"
        );

        let start = Instant::now();
        drop(handle);
        let elapsed = start.elapsed();
        assert!(
            elapsed < Duration::from_millis(200),
            "WatchHandle::drop took {elapsed:?} with 10s read_timeout; steady-state read must unblock via shutdown()"
        );

        let _ = srv_done_tx.send(());
        srv.join().unwrap();
    }

    #[test]
    fn request_invalid_utf8_returns_bad_reply() {
        let dir = tempdir().unwrap();
        let sock = dir.path().join("bad_utf8.sock");
        let listener = UnixListener::bind(&sock).unwrap();

        let srv = thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut line = String::new();
            BufReader::new(stream.try_clone().unwrap())
                .read_line(&mut line)
                .unwrap();
            stream.write_all(b"\xff\xfe\x80not-utf8\n").unwrap();
        });

        let err = request(&sock, &json!({"cmd": "status"})).unwrap_err();
        assert_eq!(err.code, "bad_reply");
        srv.join().unwrap();
    }

    #[test]
    fn request_overlong_line_returns_bad_reply() {
        let dir = tempdir().unwrap();
        let sock = dir.path().join("overlong_req.sock");
        let listener = UnixListener::bind(&sock).unwrap();

        let srv = thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut line = String::new();
            BufReader::new(stream.try_clone().unwrap())
                .read_line(&mut line)
                .unwrap();
            let chunk = vec![b'a'; 64 * 1024];
            for _ in 0..130 {
                if stream.write_all(&chunk).is_err() {
                    return;
                }
            }
            let _ = stream.write_all(b"\n");
        });

        let err = request(&sock, &json!({"cmd": "status"})).unwrap_err();
        assert_eq!(err.code, "bad_reply");
        srv.join().unwrap();
    }

    #[test]
    fn watch_cyrillic_event_split_across_read_timeout() {
        let dir = tempdir().unwrap();
        let sock = dir.path().join("cyrillic.sock");
        let listener = UnixListener::bind(&sock).unwrap();

        let srv = thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut line = String::new();
            BufReader::new(stream.try_clone().unwrap())
                .read_line(&mut line)
                .unwrap();
            writeln!(stream, r#"{{"ok":true,"subscribed":true,"protocol":1}}"#).unwrap();
            writeln!(
                stream,
                r#"{{"event":"status","status":{{"state":"idle"}}}}"#
            )
            .unwrap();

            let full = r#"{"event":"progress","name":"Привет мир"}"#.to_string() + "\n";
            let bytes = full.as_bytes();
            // Split right in the middle of Cyrillic 'П' (0xD0 0x9F)
            let split_at = bytes.iter().position(|&b| b == 0xD0).unwrap() + 1;
            stream.write_all(&bytes[..split_at]).unwrap();
            stream.flush().unwrap();
            thread::sleep(Duration::from_millis(110));
            stream.write_all(&bytes[split_at..]).unwrap();
            stream.flush().unwrap();
            thread::sleep(Duration::from_millis(200));
        });

        let mut cfg = fast_config();
        cfg.read_timeout = Duration::from_millis(40);
        let (tx, rx) = mpsc::channel();
        let handle = watch_with_config(sock, cfg, move |ev| {
            let _ = tx.send(ev);
        });

        assert_eq!(
            rx.recv_timeout(Duration::from_secs(2)).unwrap(),
            WatchEvent::Connected(json!({"state": "idle"}))
        );
        assert_eq!(
            rx.recv_timeout(Duration::from_secs(2)).unwrap(),
            WatchEvent::Event(json!({"event": "progress", "name": "Привет мир"}))
        );

        drop(handle);
        srv.join().unwrap();
    }

    #[test]
    fn watch_skips_invalid_utf8_line_and_receives_next_event() {
        let dir = tempdir().unwrap();
        let sock = dir.path().join("bad_utf8_watch.sock");
        let listener = UnixListener::bind(&sock).unwrap();

        let srv = thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut line = String::new();
            BufReader::new(stream.try_clone().unwrap())
                .read_line(&mut line)
                .unwrap();
            writeln!(stream, r#"{{"ok":true,"subscribed":true,"protocol":1}}"#).unwrap();
            writeln!(
                stream,
                r#"{{"event":"status","status":{{"state":"idle"}}}}"#
            )
            .unwrap();
            stream.write_all(b"\xff\xfe\x80broken-utf8\n").unwrap();
            writeln!(stream, r#"{{"event":"resumed"}}"#).unwrap();
            stream.flush().unwrap();
            thread::sleep(Duration::from_millis(250));
        });

        let (tx, rx) = mpsc::channel();
        let handle = watch_with_config(sock, fast_config(), move |ev| {
            let _ = tx.send(ev);
        });

        assert_eq!(
            rx.recv_timeout(Duration::from_secs(2)).unwrap(),
            WatchEvent::Connected(json!({"state": "idle"}))
        );
        assert_eq!(
            rx.recv_timeout(Duration::from_secs(2)).unwrap(),
            WatchEvent::Event(json!({"event": "resumed"}))
        );

        drop(handle);
        srv.join().unwrap();
    }

    #[test]
    fn watch_drop_stops_within_500ms_with_silent_fallback_peer() {
        let dir = tempdir().unwrap();
        let sock = dir.path().join("silent_fallback.sock");
        let listener = UnixListener::bind(&sock).unwrap();

        let (fallback_accepted_tx, fallback_accepted_rx) = mpsc::channel();
        let (done_tx, done_rx) = mpsc::channel();

        let srv = thread::spawn(move || {
            // Conn 1: ack only, no snapshot
            let (mut s1, _) = listener.accept().unwrap();
            let mut line = String::new();
            BufReader::new(s1.try_clone().unwrap())
                .read_line(&mut line)
                .unwrap();
            writeln!(s1, r#"{{"ok":true,"subscribed":true,"protocol":1}}"#).unwrap();

            // Conn 2: fallback status request — accept and stay silent!
            let (_s2, _) = listener.accept().unwrap();
            let _ = fallback_accepted_tx.send(());
            let _ = done_rx.recv_timeout(Duration::from_secs(5));
        });

        let handle = watch_with_config(sock, fast_config(), |_| {});

        fallback_accepted_rx
            .recv_timeout(Duration::from_secs(2))
            .unwrap();

        let start = Instant::now();
        drop(handle);
        let elapsed = start.elapsed();
        assert!(
            elapsed < Duration::from_millis(500),
            "WatchHandle::drop took {elapsed:?} while fallback peer was silent, expected < 500ms"
        );

        let _ = done_tx.send(());
        srv.join().unwrap();
    }

    #[test]
    fn watch_reconnects_after_socket_unlinked_and_rebound() {
        let dir = tempdir().unwrap();
        let sock = dir.path().join("rebind.sock");
        let sock_srv = sock.clone();
        let listener1 = UnixListener::bind(&sock).unwrap();

        let srv = thread::spawn(move || {
            let (mut s1, _) = listener1.accept().unwrap();
            let mut line = String::new();
            BufReader::new(s1.try_clone().unwrap())
                .read_line(&mut line)
                .unwrap();
            writeln!(s1, r#"{{"ok":true,"subscribed":true,"protocol":1}}"#).unwrap();
            writeln!(s1, r#"{{"event":"status","status":{{"gen":1}}}}"#).unwrap();
            drop(s1);
            drop(listener1);

            std::fs::remove_file(&sock_srv).unwrap();
            thread::sleep(Duration::from_millis(60));

            let listener2 = UnixListener::bind(&sock_srv).unwrap();
            let (mut s2, _) = listener2.accept().unwrap();
            line.clear();
            BufReader::new(s2.try_clone().unwrap())
                .read_line(&mut line)
                .unwrap();
            writeln!(s2, r#"{{"ok":true,"subscribed":true,"protocol":1}}"#).unwrap();
            writeln!(s2, r#"{{"event":"status","status":{{"gen":2}}}}"#).unwrap();
            thread::sleep(Duration::from_millis(200));
        });

        let (tx, rx) = mpsc::channel();
        let handle = watch_with_config(sock, fast_config(), move |ev| {
            let _ = tx.send(ev);
        });

        assert_eq!(
            rx.recv_timeout(Duration::from_secs(2)).unwrap(),
            WatchEvent::Connected(json!({"gen": 1}))
        );
        assert_eq!(
            rx.recv_timeout(Duration::from_secs(2)).unwrap(),
            WatchEvent::Disconnected
        );
        assert_eq!(
            rx.recv_timeout(Duration::from_secs(2)).unwrap(),
            WatchEvent::Connected(json!({"gen": 2}))
        );

        drop(handle);
        srv.join().unwrap();
    }

    #[test]
    fn watch_resets_backoff_after_successful_snapshot() {
        let dir = tempdir().unwrap();
        let sock = dir.path().join("backoff_reset.sock");
        let listener = UnixListener::bind(&sock).unwrap();

        let (reconnect_elapsed_tx, reconnect_elapsed_rx) = mpsc::channel();

        let srv = thread::spawn(move || {
            // Conn 1: close immediately without snapshot -> advances delay_idx from 0 (20ms) to 1 (400ms)
            let (s1, _) = listener.accept().unwrap();
            drop(s1);

            // Conn 2: send snapshot -> should reset delay_idx back to 0 (20ms), then close
            let (mut s2, _) = listener.accept().unwrap();
            let mut line = String::new();
            BufReader::new(s2.try_clone().unwrap())
                .read_line(&mut line)
                .unwrap();
            writeln!(s2, r#"{{"ok":true,"subscribed":true,"protocol":1}}"#).unwrap();
            writeln!(s2, r#"{{"event":"status","status":{{"ok":1}}}}"#).unwrap();
            thread::sleep(Duration::from_millis(30));
            let closed_at = Instant::now();
            drop(s2);

            // Conn 3: should arrive after ~20ms (reset), NOT ~400ms
            let (mut s3, _) = listener.accept().unwrap();
            let elapsed = closed_at.elapsed();
            let _ = reconnect_elapsed_tx.send(elapsed);
            line.clear();
            BufReader::new(s3.try_clone().unwrap())
                .read_line(&mut line)
                .unwrap();
            writeln!(s3, r#"{{"ok":true,"subscribed":true,"protocol":1}}"#).unwrap();
            writeln!(s3, r#"{{"event":"status","status":{{"ok":2}}}}"#).unwrap();
            thread::sleep(Duration::from_millis(150));
        });

        let cfg = WatchConfig {
            reconnect_delays: vec![Duration::from_millis(20), Duration::from_millis(400)],
            read_timeout: Duration::from_millis(40),
            snapshot_fallback_timeout: Duration::from_millis(120),
        };
        let (tx, rx) = mpsc::channel();
        let handle = watch_with_config(sock, cfg, move |ev| {
            let _ = tx.send(ev);
        });

        let elapsed = reconnect_elapsed_rx
            .recv_timeout(Duration::from_secs(3))
            .unwrap();
        assert!(
            elapsed < Duration::from_millis(200),
            "expected backoff reset to ~20ms, but reconnect took {elapsed:?}"
        );
        let mut connected = 0;
        while let Ok(ev) = rx.recv_timeout(Duration::from_millis(100)) {
            if matches!(ev, WatchEvent::Connected(_)) {
                connected += 1;
            }
        }
        assert_eq!(connected, 2);

        drop(handle);
        srv.join().unwrap();
    }

    #[test]
    fn watch_skips_overlong_line_and_receives_next_event() {
        let dir = tempdir().unwrap();
        let sock = dir.path().join("overlong.sock");
        let listener = UnixListener::bind(&sock).unwrap();

        let srv = thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut line = String::new();
            BufReader::new(stream.try_clone().unwrap())
                .read_line(&mut line)
                .unwrap();
            writeln!(stream, r#"{{"ok":true,"subscribed":true,"protocol":1}}"#).unwrap();
            writeln!(
                stream,
                r#"{{"event":"status","status":{{"state":"idle"}}}}"#
            )
            .unwrap();

            // Write > 8 MiB line in chunks, terminated by '\n'
            let chunk = vec![b'x'; 64 * 1024];
            for _ in 0..130 {
                stream.write_all(&chunk).unwrap();
            }
            stream.write_all(b"\n").unwrap();
            writeln!(stream, r#"{{"event":"after_big"}}"#).unwrap();
            stream.flush().unwrap();
            thread::sleep(Duration::from_millis(250));
        });

        let (tx, rx) = mpsc::channel();
        let handle = watch_with_config(sock, fast_config(), move |ev| {
            let _ = tx.send(ev);
        });

        assert_eq!(
            rx.recv_timeout(Duration::from_secs(2)).unwrap(),
            WatchEvent::Connected(json!({"state": "idle"}))
        );
        assert_eq!(
            rx.recv_timeout(Duration::from_secs(5)).unwrap(),
            WatchEvent::Event(json!({"event": "after_big"}))
        );

        drop(handle);
        srv.join().unwrap();
    }
}
