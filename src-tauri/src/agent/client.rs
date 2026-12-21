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
    thread: Option<JoinHandle<()>>,
}

impl Drop for WatchHandle {
    fn drop(&mut self) {
        let (lock, cvar) = &*self.stop;
        if let Ok(mut stopped) = lock.lock() {
            *stopped = true;
            cvar.notify_all();
        }
        if let Some(handle) = self.thread.take() {
            let _ = handle.join();
        }
    }
}

pub fn request(sock: &Path, req: &Value) -> Result<Value, AgentError> {
    request_with_timeout(sock, req, REQUEST_TIMEOUT)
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

    pub(super) fn request_with_timeout(
        sock: &Path,
        req: &Value,
        timeout: Duration,
    ) -> Result<Value, AgentError> {
        let mut stream = UnixStream::connect(sock).map_err(|err| match err.kind() {
            ErrorKind::NotFound | ErrorKind::ConnectionRefused => {
                AgentError::new("not_running", "qspace-agent service is not running")
            }
            _ => AgentError::new("io_error", format!("failed to connect to service: {err}")),
        })?;

        stream.set_read_timeout(Some(timeout)).map_err(|err| {
            AgentError::new("io_error", format!("set_read_timeout failed: {err}"))
        })?;
        stream.set_write_timeout(Some(timeout)).map_err(|err| {
            AgentError::new("io_error", format!("set_write_timeout failed: {err}"))
        })?;

        let mut line = serde_json::to_string(req)
            .map_err(|err| AgentError::new("invalid_request", format!("serialize error: {err}")))?;
        line.push('\n');

        stream.write_all(line.as_bytes()).map_err(map_io_err)?;
        stream.flush().map_err(map_io_err)?;

        let mut reader = BufReader::new(stream);
        let mut reply = String::new();
        let n = reader.read_line(&mut reply).map_err(map_io_err)?;
        if n == 0 {
            return Err(AgentError::new("io_error", "unexpected EOF from service"));
        }

        let val: Value = serde_json::from_str(reply.trim()).map_err(|err| {
            AgentError::new("invalid_response", format!("invalid JSON reply: {err}"))
        })?;

        if val.get("ok").and_then(Value::as_bool) == Some(false) {
            let msg = val
                .get("error")
                .and_then(Value::as_str)
                .unwrap_or("service returned an error");
            return Err(AgentError::new("service_error", msg));
        }

        Ok(val)
    }

    pub(super) fn watch_with_config<F>(sock: PathBuf, config: WatchConfig, on: F) -> WatchHandle
    where
        F: Fn(WatchEvent) + Send + 'static,
    {
        let stop = Arc::new((Mutex::new(false), Condvar::new()));
        let stop_bg = Arc::clone(&stop);

        let handle = thread::spawn(move || {
            watch_loop(&sock, &config, &stop_bg, &on);
        });

        WatchHandle {
            stop,
            thread: Some(handle),
        }
    }

    fn watch_loop<F>(sock: &Path, config: &WatchConfig, stop: &(Mutex<bool>, Condvar), on: &F)
    where
        F: Fn(WatchEvent),
    {
        let mut disconnected_emitted = false;
        let mut delay_idx: usize = 0;

        while !is_stopped(stop) {
            let connected_in_session = run_session(sock, config, stop, on);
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
        on: &F,
    ) -> bool
    where
        F: Fn(WatchEvent),
    {
        let Ok(mut stream) = UnixStream::connect(sock) else {
            return false;
        };

        if stream.set_read_timeout(Some(config.read_timeout)).is_err()
            || stream.set_write_timeout(Some(ACK_TIMEOUT)).is_err()
        {
            return false;
        }

        let sub_req = "{\"cmd\":\"subscribe\",\"snapshot\":true}\n";
        if stream.write_all(sub_req.as_bytes()).is_err() || stream.flush().is_err() {
            return false;
        }

        let mut reader = BufReader::new(stream);

        // Line 1: acknowledgement
        let ack_line =
            match read_line_interruptible(&mut reader, stop, Some(Instant::now() + ACK_TIMEOUT)) {
                ReadOutcome::Line(l) => l,
                _ => return false,
            };

        let Ok(ack_val) = serde_json::from_str::<Value>(ack_line.trim()) else {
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
            match read_line_interruptible(&mut reader, stop, Some(snapshot_deadline)) {
                ReadOutcome::Line(line) => {
                    let trimmed = line.trim();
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
                    match fetch_fallback_status(sock) {
                        Ok(status) => break status,
                        Err(_) => return false,
                    }
                }
                ReadOutcome::DeadlineExpired => match fetch_fallback_status(sock) {
                    Ok(status) => break status,
                    Err(_) => return false,
                },
                ReadOutcome::Stopped | ReadOutcome::Eof | ReadOutcome::Error => return false,
            }
        };

        if is_stopped(stop) {
            return false;
        }

        on(WatchEvent::Connected(snapshot));
        if let Some(ev) = pending_event {
            on(WatchEvent::Event(ev));
        }

        // Steady-state event loop
        while let ReadOutcome::Line(line) = read_line_interruptible(&mut reader, stop, None) {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                continue;
            }
            if let Ok(val) = serde_json::from_str::<Value>(trimmed) {
                on(WatchEvent::Event(val));
            }
        }

        true
    }

    fn fetch_fallback_status(sock: &Path) -> Result<Value, AgentError> {
        let reply = request_with_timeout(sock, &json!({"cmd": "status"}), FALLBACK_STATUS_TIMEOUT)?;
        if let Some(status) = reply.get("status")
            && status.is_object()
        {
            return Ok(status.clone());
        }
        Ok(reply)
    }

    enum ReadOutcome {
        Line(String),
        Eof,
        Stopped,
        DeadlineExpired,
        Error,
    }

    fn read_line_interruptible(
        reader: &mut BufReader<UnixStream>,
        stop: &(Mutex<bool>, Condvar),
        deadline: Option<Instant>,
    ) -> ReadOutcome {
        let mut line = String::new();
        loop {
            if is_stopped(stop) {
                return ReadOutcome::Stopped;
            }
            if let Some(d) = deadline
                && Instant::now() >= d
            {
                return ReadOutcome::DeadlineExpired;
            }
            match reader.read_line(&mut line) {
                Ok(0) => {
                    if line.is_empty() {
                        return ReadOutcome::Eof;
                    }
                    return ReadOutcome::Line(line);
                }
                Ok(_) => return ReadOutcome::Line(line),
                Err(err) if matches!(err.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => {
                    continue;
                }
                Err(_) => return ReadOutcome::Error,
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
}
