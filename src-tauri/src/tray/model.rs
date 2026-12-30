use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde_json::Value;

pub const SYNC_RUNNING_GRACE: Duration = Duration::from_secs(2);
pub const THROTTLE_INTERVAL: Duration = Duration::from_millis(500);
pub const MAX_ERROR_CHARS: usize = 60;
pub const PROGRESS_REFRESH_INTERVAL: Duration = Duration::from_secs(2);
pub const STARVATION_ACCEPT_INTERVAL: Duration = Duration::from_secs(2);
pub const RPC_ERROR_MIN_DURATION: Duration = Duration::from_secs(10);
pub const INFO_POLL_DELAYS: &[Duration] = &[
    Duration::from_secs(5),
    Duration::from_secs(15),
    Duration::from_secs(30),
    Duration::from_secs(60),
];

/// Backoff schedule for periodic `qspace-agent info --json` polls while idle,
/// disconnected, unconfigured, or failing.
#[derive(Debug, Clone)]
pub struct InfoPollBackoff {
    delays: Vec<Duration>,
    index: usize,
}

impl InfoPollBackoff {
    pub fn new(delays: Vec<Duration>) -> Self {
        Self { delays, index: 0 }
    }

    pub fn default_schedule() -> Self {
        Self::new(INFO_POLL_DELAYS.to_vec())
    }

    pub fn peek_delay(&self) -> Duration {
        self.delays
            .get(self.index)
            .or_else(|| self.delays.last())
            .copied()
            .unwrap_or_else(|| Duration::from_secs(5))
    }

    pub fn next_delay(&mut self) -> Duration {
        let delay = self.peek_delay();
        if self.index + 1 < self.delays.len() {
            self.index += 1;
        }
        delay
    }

    pub fn reset(&mut self) {
        self.index = 0;
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TrayIcon {
    Ok,
    Sync,
    Paused,
    Error,
    /// Cleanup mode is on: mass-change protection is off for a while.
    Cleanup,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PauseItem {
    Pause,
    Resume,
    StartService,
    Disabled,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TrayView {
    pub icon: TrayIcon,
    pub line: String,
    pub pause: PauseItem,
    pub open_folder: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct LastCycle {
    pub failed: bool,
    pub offline: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct AgentStatus {
    pub paused: bool,
    pub reason: Option<String>,
    pub pause_code: Option<String>,
    pub running_cycle: bool,
    pub last_error: Option<String>,
    pub last_cycle: Option<LastCycle>,
    pub pending_download_files: u64,
    pub pending_upload_files: u64,
    pub root: Option<String>,
    /// `cleanup_until` of the service status (end of cleanup mode), if any.
    pub cleanup_until: Option<SystemTime>,
    /// Whether cleanup mode is on right now; refreshed from the wall clock by `TrayState::as_input`.
    pub cleanup_active: bool,
    /// Folders the service holds back and does not send (`held` of the status; an older service omits it).
    pub held_folders: usize,
    /// Some of them may be single files: the service did not call each a folder.
    pub held_may_be_files: bool,
    /// A connection setting, not an error or a count of edited files.
    pub read_only_cloud: bool,
}

impl AgentStatus {
    pub fn from_status_json(val: &Value) -> Self {
        let obj = val.get("status").filter(|v| v.is_object()).unwrap_or(val);

        let paused = obj.get("paused").and_then(Value::as_bool).unwrap_or(false);
        let reason = obj
            .get("reason")
            .and_then(Value::as_str)
            .map(ToOwned::to_owned);
        let pause_code = parse_pause_code(obj);
        let running_cycle = obj
            .get("running_cycle")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        let last_error = obj
            .get("last_error")
            .and_then(Value::as_str)
            .map(ToOwned::to_owned);
        let last_cycle = obj.get("last_cycle").and_then(parse_last_cycle);
        let pending_download_files = obj
            .get("pending_download_files")
            .and_then(Value::as_u64)
            .unwrap_or(0);
        let pending_upload_files = obj
            .get("pending_upload_files")
            .and_then(Value::as_u64)
            .unwrap_or(0);
        let root = obj
            .get("root")
            .and_then(Value::as_str)
            .filter(|s| !s.is_empty())
            .map(ToOwned::to_owned);
        let cleanup_until = parse_cleanup_until(obj);
        let (held_folders, held_may_be_files) = count_held(obj);

        Self {
            paused,
            reason,
            pause_code,
            running_cycle,
            last_error,
            last_cycle,
            pending_download_files,
            pending_upload_files,
            root,
            cleanup_until,
            cleanup_active: false,
            held_folders,
            held_may_be_files,
            read_only_cloud: obj.get("refused").and_then(Value::as_array).is_some_and(|items| {
                items.iter().any(|item| item.get("op").and_then(Value::as_str) == Some("ReadOnlyCloud"))
            }),
        }
    }

    /// Returns `true` when paused by the user (not a guard stop):
    /// prefers structured `pause.code == "user"` when `pause` is present,
    /// otherwise falls back to the legacy `"paused by user"` reason string.
    pub fn is_user_pause(&self) -> bool {
        if !self.paused {
            return false;
        }
        match self.pause_code.as_deref() {
            Some(code) => code == "user",
            None => non_empty(self.reason.as_deref()) == Some("paused by user"),
        }
    }
}

fn parse_cleanup_until(obj: &Value) -> Option<SystemTime> {
    parse_iso_utc(obj.get("cleanup_until")?.as_str()?)
}

/// Parses `YYYY-MM-DDTHH:MM:SS[.fff]Z` (or `+00:00`) into a wall-clock time. Anything else is `None`.
pub fn parse_iso_utc(text: &str) -> Option<SystemTime> {
    let t = text.trim();
    let (date, rest) = t.split_once('T')?;
    // Time zone: `Z`, or `+HH:MM` / `+HHMM` / `+HH` / `-HH:MM`...; the offset is subtracted to get UTC.
    let (time, offset_secs): (&str, i64) = if let Some(time) = rest.strip_suffix('Z') {
        (time, 0)
    } else {
        let pos = rest.rfind(['+', '-'])?;
        let (time, off) = rest.split_at(pos);
        let sign = if off.starts_with('-') { -1 } else { 1 };
        let digits: String = off[1..].chars().filter(|c| *c != ':').collect();
        if !digits.bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        let (h, m) = match digits.len() {
            2 => (digits.parse::<i64>().ok()?, 0),
            4 => (digits[..2].parse::<i64>().ok()?, digits[2..].parse::<i64>().ok()?),
            _ => return None,
        };
        if h > 23 || m > 59 {
            return None;
        }
        (time, sign * (h * 3_600 + m * 60))
    };
    let mut d = date.split('-');
    let year: i64 = d.next()?.parse().ok()?;
    let month: i64 = d.next()?.parse().ok()?;
    let day: i64 = d.next()?.parse().ok()?;
    if d.next().is_some() || !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return None;
    }
    let (hms, frac) = match time.split_once('.') {
        Some((a, b)) => (a, Some(b)),
        None => (time, None),
    };
    let mut p = hms.split(':');
    let hour: i64 = p.next()?.parse().ok()?;
    let minute: i64 = p.next()?.parse().ok()?;
    let second: i64 = p.next()?.parse().ok()?;
    if p.next().is_some() || hour > 23 || minute > 59 || second > 60 {
        return None;
    }
    let nanos: u32 = match frac {
        Some(f) if !f.is_empty() && f.bytes().all(|b| b.is_ascii_digit()) => {
            let digits: String = f.chars().take(9).collect();
            let padded = format!("{digits:0<9}");
            padded.parse().ok()?
        }
        Some(_) => return None,
        None => 0,
    };
    // Days from civil (Howard Hinnant's algorithm).
    let y = if month <= 2 { year - 1 } else { year };
    let era = (if y >= 0 { y } else { y - 399 }) / 400;
    let yoe = y - era * 400;
    let mp = (month + 9) % 12;
    let doy = (153 * mp + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146_097 + doe - 719_468;
    let secs = days * 86_400 + hour * 3_600 + minute * 60 + second - offset_secs;
    let secs = u64::try_from(secs).ok()?;
    Some(UNIX_EPOCH + Duration::new(secs, nanos))
}

/// Entries of `held` that name something, as the window counts them (`src/desktop/heldFolders.ts`),
/// and whether any of them is not said to be a folder.
fn count_held(obj: &Value) -> (usize, bool) {
    let Some(list) = obj.get("held").and_then(Value::as_array) else {
        return (0, false);
    };
    let text = |entry: &Value, key: &str| {
        entry
            .get(key)
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string()
    };
    let named: Vec<&Value> = list
        .iter()
        .filter(|entry| {
            !text(entry, "name").is_empty()
                || text(entry, "path")
                    .split(['/', '\\'])
                    .any(|part| !part.is_empty())
        })
        .collect();
    let may_be_files = named.iter().any(|entry| text(entry, "kind") != "folder");
    (named.len(), may_be_files)
}

/// «Everything is in sync» is not true while something is held back.
fn synced_line(held: usize, may_be_files: bool) -> String {
    if held == 0 {
        return "Синхронизировано".to_string();
    }
    let one = held % 10 == 1 && held % 100 != 11;
    let what = match (one, may_be_files) {
        (true, false) => "папки",
        (false, false) => "папок",
        (true, true) => "папки или файла",
        (false, true) => "папок и файлов",
    };
    format!("Синхронизировано, кроме {held} {what}")
}

fn parse_pause_code(obj: &Value) -> Option<String> {
    let pause = obj.get("pause")?;
    if pause.is_null() {
        return None;
    }
    Some(
        pause
            .get("code")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string(),
    )
}

fn parse_last_cycle(val: &Value) -> Option<LastCycle> {
    let obj = val.as_object()?;
    let failed = obj
        .get("failed")
        .and_then(|v| v.as_bool().or_else(|| v.as_u64().map(|n| n > 0)))
        .unwrap_or(false);
    let offline = obj.get("offline").and_then(Value::as_bool).unwrap_or(false);
    Some(LastCycle { failed, offline })
}

/// Returns `true` only when sending `resume` cannot silently accept a guard stop:
/// either the service is not paused, or it is a user pause (`pause.code == "user"`
/// when `pause` is present, else `reason == "paused by user"`).
pub fn is_safe_to_resume(status_json: &Value) -> bool {
    let status = AgentStatus::from_status_json(status_json);
    if !status.paused {
        return true;
    }
    status.is_user_pause()
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EventRefresh {
    None,
    Immediate,
    ProgressThrottled,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RpcError {
    pub message: String,
    pub set_at: Instant,
    pub status_seen_after: bool,
}

/// Pure gate tracking which watcher instance owns incoming `WatchEvent`s.
/// Any event from a dropped or replaced watcher is rejected before touching state.
#[derive(Debug, Clone)]
pub struct WatchGate {
    next_id: u64,
    active_id: Option<u64>,
}

impl Default for WatchGate {
    fn default() -> Self {
        Self::new()
    }
}

impl WatchGate {
    pub fn new() -> Self {
        Self {
            next_id: 1,
            active_id: None,
        }
    }

    pub fn start_watcher(&mut self) -> u64 {
        let id = self.next_id;
        self.next_id += 1;
        self.active_id = Some(id);
        id
    }

    pub fn drop_watcher(&mut self) {
        self.active_id = None;
    }

    pub fn is_current(&self, watch_id: u64) -> bool {
        self.active_id == Some(watch_id)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RefreshToken {
    pub conn_id: u64,
    pub gen_id: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RefreshDecision {
    pub accept: bool,
    pub next: Option<RefreshToken>,
}

/// Pure coordinator for single-in-flight `status` refreshes with connection-scoped
/// tokens, generation-based stale reply rejection, dirty coalescing, 2 s progress
/// throttling, and same-connection 2 s anti-starvation.
#[derive(Debug, Clone, Default)]
pub struct StatusRefreshCoordinator {
    connected: bool,
    conn_id: u64,
    generation: u64,
    in_flight: Option<RefreshToken>,
    dirty: bool,
    last_progress_request: Option<Instant>,
    last_accepted: Option<Instant>,
}

impl StatusRefreshCoordinator {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn on_watcher_reset(&mut self) {
        self.connected = false;
        self.conn_id += 1;
        self.generation += 1;
        self.in_flight = None;
        self.dirty = false;
        self.last_accepted = None;
        self.last_progress_request = None;
    }

    pub fn on_connected(&mut self, now: Instant) {
        self.connected = true;
        self.conn_id += 1;
        self.generation += 1;
        self.in_flight = None;
        self.dirty = false;
        self.last_accepted = Some(now);
        self.last_progress_request = None;
    }

    pub fn on_disconnected(&mut self) {
        self.connected = false;
        self.conn_id += 1;
        self.generation += 1;
        self.in_flight = None;
        self.dirty = false;
        self.last_accepted = None;
        self.last_progress_request = None;
    }

    pub fn on_fresh_status(&mut self, now: Instant) {
        self.generation += 1;
        self.last_accepted = Some(now);
    }

    pub fn on_event(&mut self, kind: EventRefresh, now: Instant) -> Option<RefreshToken> {
        if !self.connected {
            return None;
        }
        match kind {
            EventRefresh::None => {
                self.generation += 1;
                self.last_accepted = Some(now);
                None
            }
            EventRefresh::Immediate => {
                self.generation += 1;
                self.request_refresh(now)
            }
            EventRefresh::ProgressThrottled => {
                let due = self
                    .last_progress_request
                    .is_none_or(|t| now.saturating_duration_since(t) >= PROGRESS_REFRESH_INTERVAL);
                if due {
                    self.last_progress_request = Some(now);
                    self.request_refresh(now)
                } else {
                    None
                }
            }
        }
    }

    pub fn request_refresh(&mut self, now: Instant) -> Option<RefreshToken> {
        if !self.connected {
            return None;
        }
        if self.in_flight.is_some() {
            self.dirty = true;
            return None;
        }
        let token = RefreshToken {
            conn_id: self.conn_id,
            gen_id: self.generation,
        };
        self.in_flight = Some(token);
        self.dirty = false;
        self.last_progress_request = Some(now);
        Some(token)
    }

    pub fn finish_ok(&mut self, token: RefreshToken, now: Instant) -> RefreshDecision {
        if !self.connected || token.conn_id != self.conn_id {
            return RefreshDecision {
                accept: false,
                next: None,
            };
        }

        if self.in_flight == Some(token) {
            self.in_flight = None;
        }

        let is_stale = token.gen_id < self.generation;
        let starved = self
            .last_accepted
            .is_none_or(|t| now.saturating_duration_since(t) >= STARVATION_ACCEPT_INTERVAL);
        let accept = !is_stale || starved;
        if accept {
            self.last_accepted = Some(now);
        }

        let next = if self.dirty || !accept {
            let next_token = RefreshToken {
                conn_id: self.conn_id,
                gen_id: self.generation,
            };
            self.in_flight = Some(next_token);
            self.dirty = false;
            self.last_progress_request = Some(now);
            Some(next_token)
        } else {
            None
        };

        RefreshDecision { accept, next }
    }

    pub fn finish_err(&mut self, token: RefreshToken) {
        if !self.connected || token.conn_id != self.conn_id {
            return;
        }
        if self.in_flight == Some(token) {
            self.in_flight = None;
        }
        self.dirty = false;
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TrayInput {
    pub finishing_setup: bool,
    pub configured: bool,
    pub service_running: bool,
    pub status: AgentStatus,
    pub root: Option<String>,
    pub start_service_error: Option<String>,
    pub rpc_error: Option<RpcError>,
    pub running_cycle_since: Option<Instant>,
    pub now: Instant,
}

impl TrayInput {
    pub fn synced(now: Instant) -> Self {
        Self {
            finishing_setup: false,
            configured: true,
            service_running: true,
            status: AgentStatus::default(),
            root: Some("/home/user/Q Space".to_string()),
            start_service_error: None,
            rpc_error: None,
            running_cycle_since: None,
            now,
        }
    }
}

/// Pure mutable state held by the tray coordinator, reduced from `info` and `WatchEvent`s.
#[derive(Debug, Clone, Default)]
pub struct TrayState {
    pub finishing_setup: bool,
    pub configured: bool,
    pub service_running: bool,
    pub status: AgentStatus,
    pub root: Option<String>,
    pub start_service_error: Option<String>,
    pub rpc_error: Option<RpcError>,
    pub running_cycle_since: Option<Instant>,
}

impl TrayState {
    pub fn on_disconnected(&mut self) {
        self.service_running = false;
        self.status = AgentStatus::default();
        self.running_cycle_since = None;
        self.rpc_error = None;
    }

    pub fn on_unconfigured(&mut self) {
        self.configured = false;
        self.service_running = false;
        self.status = AgentStatus::default();
        self.root = None;
        self.start_service_error = None;
        self.rpc_error = None;
        self.running_cycle_since = None;
    }

    pub fn set_rpc_error(&mut self, message: String, now: Instant) {
        self.rpc_error = Some(RpcError {
            message,
            set_at: now,
            status_seen_after: false,
        });
    }

    pub fn expire_rpc_error(&mut self, now: Instant) {
        if self.rpc_error.as_ref().is_some_and(|e| {
            e.status_seen_after && now.saturating_duration_since(e.set_at) >= RPC_ERROR_MIN_DURATION
        }) {
            self.rpc_error = None;
        }
    }

    pub fn apply_snapshot(&mut self, val: &Value, now: Instant) {
        let next = AgentStatus::from_status_json(val);
        if next.running_cycle {
            if self.running_cycle_since.is_none() {
                self.running_cycle_since = Some(now);
            }
        } else {
            self.running_cycle_since = None;
        }
        if let Some(ref r) = next.root {
            self.root = Some(r.clone());
        }
        self.status = next;
        if let Some(ref mut err) = self.rpc_error {
            err.status_seen_after = true;
        }
        self.expire_rpc_error(now);
    }

    /// Applies an incremental watch event from `qspace-agent` and returns how
    /// the caller should refresh `status`.
    pub fn apply_event(&mut self, val: &Value, now: Instant) -> EventRefresh {
        let event = val.get("event").and_then(Value::as_str).unwrap_or("");
        match event {
            "status" => {
                self.apply_snapshot(val, now);
                EventRefresh::None
            }
            "cycle_started" => {
                self.status.running_cycle = true;
                if self.running_cycle_since.is_none() {
                    self.running_cycle_since = Some(now);
                }
                EventRefresh::Immediate
            }
            "cycle_finished" => {
                self.status.running_cycle = false;
                self.running_cycle_since = None;
                self.status.pending_download_files = 0;
                self.status.pending_upload_files = 0;
                if let Some(lc) = val.get("last_cycle").and_then(parse_last_cycle) {
                    self.status.last_cycle = Some(lc);
                } else if val.get("offline").is_some() || val.get("failed").is_some() {
                    self.status.last_cycle = parse_last_cycle(val);
                }
                let failed = self.status.last_cycle.as_ref().is_some_and(|c| c.failed);
                if let Some(err) = val
                    .get("error")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                {
                    self.status.last_error = Some(err.to_string());
                } else if !failed {
                    self.status.last_error = None;
                }
                EventRefresh::Immediate
            }
            "error" => {
                // Hard cycle failure sends `error` and no `cycle_finished`.
                self.status.running_cycle = false;
                self.running_cycle_since = None;
                self.status.pending_download_files = 0;
                self.status.pending_upload_files = 0;
                if let Some(msg) = val
                    .get("message")
                    .or_else(|| val.get("error"))
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                {
                    self.status.last_error = Some(msg.to_string());
                }
                EventRefresh::Immediate
            }
            "paused" => {
                self.status.paused = true;
                self.status.reason = val
                    .get("reason")
                    .and_then(Value::as_str)
                    .map(ToOwned::to_owned);
                self.status.pause_code = parse_pause_code(val);
                EventRefresh::Immediate
            }
            "cleanup_changed" => {
                self.status.cleanup_until = parse_cleanup_until(val);
                EventRefresh::Immediate
            }
            "resumed" => {
                self.status.paused = false;
                self.status.reason = None;
                self.status.pause_code = None;
                EventRefresh::Immediate
            }
            "download_progress" | "upload_progress" => EventRefresh::ProgressThrottled,
            "download_finished" | "upload_finished" | "policy_changed" => EventRefresh::Immediate,
            _ => {
                if val.get("status").is_some_and(Value::is_object) {
                    self.apply_snapshot(val, now);
                    EventRefresh::None
                } else {
                    EventRefresh::Immediate
                }
            }
        }
    }

    pub fn effective_root(&self) -> Option<&str> {
        self.status
            .root
            .as_deref()
            .or(self.root.as_deref())
            .filter(|s| !s.is_empty())
    }

    /// Returns the timestamp when a quiet `running_cycle` crosses the 2 s grace threshold.
    pub fn next_running_cycle_deadline(&self, now: Instant) -> Option<Instant> {
        if !self.configured || !self.service_running || !self.status.running_cycle {
            return None;
        }
        let since = self.running_cycle_since?;
        let threshold = since + SYNC_RUNNING_GRACE + Duration::from_millis(1);
        (now < threshold).then_some(threshold)
    }

    /// Returns the timestamp when an `rpc_error` that already saw a status snapshot expires.
    pub fn next_rpc_error_deadline(&self, now: Instant) -> Option<Instant> {
        let err = self.rpc_error.as_ref()?;
        if !err.status_seen_after {
            return None;
        }
        let expires_at = err.set_at + RPC_ERROR_MIN_DURATION;
        (now < expires_at).then_some(expires_at)
    }

    /// When cleanup mode ends, so the tray can leave the red state without waiting for another event.
    pub fn next_cleanup_deadline(&self, now: Instant) -> Option<Instant> {
        let left = self
            .status
            .cleanup_until?
            .duration_since(SystemTime::now())
            .ok()?;
        (!left.is_zero()).then(|| now + left)
    }

    pub fn as_input(&self, now: Instant) -> TrayInput {
        let mut status = self.status.clone();
        status.cleanup_active = status
            .cleanup_until
            .is_some_and(|until| until > SystemTime::now());
        TrayInput {
            finishing_setup: self.finishing_setup,
            configured: self.configured,
            service_running: self.service_running,
            status,
            root: self.root.clone(),
            start_service_error: self.start_service_error.clone(),
            rpc_error: self.rpc_error.clone(),
            running_cycle_since: self.running_cycle_since,
            now,
        }
    }
}

fn non_empty(s: Option<&str>) -> Option<&str> {
    s.map(str::trim).filter(|s| !s.is_empty())
}

fn format_error_line(err: &str) -> String {
    let first_line = err
        .lines()
        .map(str::trim)
        .find(|l| !l.is_empty())
        .unwrap_or("");
    let char_count = first_line.chars().count();
    if char_count <= MAX_ERROR_CHARS {
        format!("Ошибка: {first_line}")
    } else {
        let prefix: String = first_line.chars().take(MAX_ERROR_CHARS - 1).collect();
        format!("Ошибка: {prefix}…")
    }
}

pub fn plural_files(n: u64) -> String {
    let rem100 = n % 100;
    let rem10 = n % 10;
    let word = if (11..=14).contains(&rem100) {
        "файлов"
    } else if rem10 == 1 {
        "файл"
    } else if (2..=4).contains(&rem10) {
        "файла"
    } else {
        "файлов"
    };
    format!("{n} {word}")
}

pub fn derive(input: &TrayInput) -> TrayView {
    // 0. Quit requested while setup is running
    if input.finishing_setup {
        return TrayView {
            icon: TrayIcon::Sync,
            line: "Завершаю подключение…".to_string(),
            pause: PauseItem::Disabled,
            open_folder: false,
        };
    }

    let open_folder = input.configured
        && input
            .status
            .root
            .as_deref()
            .or(input.root.as_deref())
            .is_some_and(|r| !r.is_empty());

    // 1. Not configured
    if !input.configured {
        return TrayView {
            icon: TrayIcon::Paused,
            line: "Компьютер не подключён".to_string(),
            pause: PauseItem::Disabled,
            open_folder: false,
        };
    }

    // 2. Service not running
    if !input.service_running {
        if let Some(err) = non_empty(input.start_service_error.as_deref()) {
            return TrayView {
                icon: TrayIcon::Error,
                line: format_error_line(err),
                pause: PauseItem::StartService,
                open_folder,
            };
        }
        return TrayView {
            icon: TrayIcon::Paused,
            line: "Служба не запущена".to_string(),
            pause: PauseItem::StartService,
            open_folder,
        };
    }

    let active_rpc_error = input.rpc_error.as_ref().and_then(|e| {
        let expired = e.status_seen_after
            && input.now.saturating_duration_since(e.set_at) >= RPC_ERROR_MIN_DURATION;
        if expired {
            None
        } else {
            non_empty(Some(e.message.as_str()))
        }
    });

    // 3. Paused (user pause vs guard stop)
    if input.status.paused {
        if !input.status.is_user_pause() {
            return TrayView {
                icon: TrayIcon::Error,
                line: "Остановлено: нужна проверка".to_string(),
                pause: PauseItem::Disabled,
                open_folder,
            };
        }
        if let Some(err) = active_rpc_error {
            return TrayView {
                icon: TrayIcon::Error,
                line: format_error_line(err),
                pause: PauseItem::Resume,
                open_folder,
            };
        }
        // A pause by the person stays visible even while cleanup mode is on.
        return TrayView {
            icon: TrayIcon::Paused,
            line: if input.status.cleanup_active {
                "Пауза. Режим уборки включён".to_string()
            } else {
                "Пауза".to_string()
            },
            pause: PauseItem::Resume,
            open_folder,
        };
    }

    let effective_error =
        active_rpc_error.or_else(|| non_empty(input.status.last_error.as_deref()));

    // 3b. Cleanup mode is on: a red state, unless an error or a stop is being shown (handled above/below).
    if input.status.cleanup_active && effective_error.is_none() {
        return TrayView {
            icon: TrayIcon::Cleanup,
            line: "Режим уборки: массовые удаления не останавливаются".to_string(),
            pause: PauseItem::Pause,
            open_folder,
        };
    }

    // 4. Hub offline (after pause, before error; only when no error)
    if input.status.last_cycle.as_ref().is_some_and(|c| c.offline) && effective_error.is_none() {
        return TrayView {
            icon: TrayIcon::Paused,
            line: "Нет связи с хабом".to_string(),
            pause: PauseItem::Pause,
            open_folder,
        };
    }

    // 5. Error
    if let Some(err) = effective_error {
        return TrayView {
            icon: TrayIcon::Error,
            line: format_error_line(err),
            pause: PauseItem::Pause,
            open_folder,
        };
    }

    // 6. Active transfer / long running cycle
    if input.status.pending_download_files > 0 {
        return TrayView {
            icon: TrayIcon::Sync,
            line: format!(
                "Загрузка {}",
                plural_files(input.status.pending_download_files)
            ),
            pause: PauseItem::Pause,
            open_folder,
        };
    }

    if input.status.pending_upload_files > 0 {
        return TrayView {
            icon: TrayIcon::Sync,
            line: format!(
                "Выгрузка {}",
                plural_files(input.status.pending_upload_files)
            ),
            pause: PauseItem::Pause,
            open_folder,
        };
    }

    if input.status.running_cycle
        && input
            .running_cycle_since
            .is_some_and(|since| input.now.saturating_duration_since(since) > SYNC_RUNNING_GRACE)
    {
        return TrayView {
            icon: TrayIcon::Sync,
            line: "Синхронизация…".to_string(),
            pause: PauseItem::Pause,
            open_folder,
        };
    }

    // 7. Idle / synced
    TrayView {
        icon: TrayIcon::Ok,
        line: if input.status.held_folders == 0 && input.status.read_only_cloud {
            "Есть папки только для чтения. Изменения в них остаются на устройстве".to_string()
        } else {
            synced_line(input.status.held_folders, input.status.held_may_be_files)
        },
        pause: PauseItem::Pause,
        open_folder,
    }
}

#[derive(Debug, Clone)]
pub struct TrayThrottler {
    min_interval: Duration,
    last_emitted: Option<(TrayView, Instant)>,
    pending: Option<TrayView>,
}

impl TrayThrottler {
    pub fn new(min_interval: Duration) -> Self {
        Self {
            min_interval,
            last_emitted: None,
            pending: None,
        }
    }

    pub fn push(&mut self, view: TrayView, now: Instant) -> Option<TrayView> {
        let Some((last_view, last_at)) = &self.last_emitted else {
            self.last_emitted = Some((view.clone(), now));
            self.pending = None;
            return Some(view);
        };

        if view == *last_view {
            self.pending = None;
            return None;
        }

        if now.saturating_duration_since(*last_at) >= self.min_interval {
            self.last_emitted = Some((view.clone(), now));
            self.pending = None;
            return Some(view);
        }

        self.pending = Some(view);
        None
    }

    pub fn next_flush_at(&self) -> Option<Instant> {
        self.pending.as_ref()?;
        self.last_emitted
            .as_ref()
            .map(|(_, last_at)| *last_at + self.min_interval)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn plural_files_russian_declension() {
        let cases = [
            (0, "0 файлов"),
            (1, "1 файл"),
            (2, "2 файла"),
            (3, "3 файла"),
            (4, "4 файла"),
            (5, "5 файлов"),
            (10, "10 файлов"),
            (11, "11 файлов"),
            (12, "12 файлов"),
            (14, "14 файлов"),
            (20, "20 файлов"),
            (21, "21 файл"),
            (22, "22 файла"),
            (25, "25 файлов"),
            (101, "101 файл"),
            (111, "111 файлов"),
            (112, "112 файлов"),
            (124, "124 файла"),
        ];
        for (n, expected) in cases {
            assert_eq!(plural_files(n), expected, "n={n}");
        }
    }

    #[test]
    fn derive_table_of_all_states_and_priorities() {
        let t0 = Instant::now();
        let t_short = t0 + Duration::from_secs(2);
        let t_long = t0 + Duration::from_millis(2001);

        let long_ascii = "a".repeat(75);
        let expected_ascii = format!("Ошибка: {}…", "a".repeat(59));

        let long_cyrillic = "о".repeat(70);
        let expected_cyrillic = format!("Ошибка: {}…", "о".repeat(59));

        let exact_60 = "x".repeat(60);
        let expected_exact_60 = format!("Ошибка: {exact_60}");

        struct Case {
            name: &'static str,
            input: TrayInput,
            expected: TrayView,
        }

        let cases = vec![
            Case {
                name: "finishing setup while quitting overrides all other state",
                input: TrayInput {
                    finishing_setup: true,
                    ..TrayInput::synced(t0)
                },
                expected: TrayView {
                    icon: TrayIcon::Sync,
                    line: "Завершаю подключение…".into(),
                    pause: PauseItem::Disabled,
                    open_folder: false,
                },
            },
            Case {
                name: "not configured",
                input: TrayInput {
                    finishing_setup: false,
                    configured: false,
                    service_running: false,
                    status: AgentStatus {
                        last_error: Some("ignored".into()),
                        ..Default::default()
                    },
                    root: None,
                    start_service_error: None,
                    rpc_error: None,
                    running_cycle_since: None,
                    now: t0,
                },
                expected: TrayView {
                    icon: TrayIcon::Paused,
                    line: "Компьютер не подключён".into(),
                    pause: PauseItem::Disabled,
                    open_folder: false,
                },
            },
            Case {
                name: "service not running with known root",
                input: TrayInput {
                    finishing_setup: false,
                    configured: true,
                    service_running: false,
                    status: AgentStatus::default(),
                    root: Some("/home/user/Q Space".into()),
                    start_service_error: None,
                    rpc_error: None,
                    running_cycle_since: None,
                    now: t0,
                },
                expected: TrayView {
                    icon: TrayIcon::Paused,
                    line: "Служба не запущена".into(),
                    pause: PauseItem::StartService,
                    open_folder: true,
                },
            },
            Case {
                name: "service not running with unknown root",
                input: TrayInput {
                    finishing_setup: false,
                    configured: true,
                    service_running: false,
                    status: AgentStatus::default(),
                    root: None,
                    start_service_error: None,
                    rpc_error: None,
                    running_cycle_since: None,
                    now: t0,
                },
                expected: TrayView {
                    icon: TrayIcon::Paused,
                    line: "Служба не запущена".into(),
                    pause: PauseItem::StartService,
                    open_folder: false,
                },
            },
            Case {
                name: "service start failure shows error line and keeps StartService",
                input: TrayInput {
                    finishing_setup: false,
                    configured: true,
                    service_running: false,
                    status: AgentStatus::default(),
                    root: Some("/home/user/Q Space".into()),
                    start_service_error: Some("systemd unit failed\ndetails".into()),
                    rpc_error: None,
                    running_cycle_since: None,
                    now: t0,
                },
                expected: TrayView {
                    icon: TrayIcon::Error,
                    line: "Ошибка: systemd unit failed".into(),
                    pause: PauseItem::StartService,
                    open_folder: true,
                },
            },
            Case {
                name: "paused by user",
                input: TrayInput {
                    status: AgentStatus {
                        paused: true,
                        reason: Some("paused by user".into()),
                        last_error: Some("old error".into()),
                        last_cycle: Some(LastCycle {
                            failed: false,
                            offline: true,
                        }),
                        pending_download_files: 3,
                        ..Default::default()
                    },
                    ..TrayInput::synced(t0)
                },
                expected: TrayView {
                    icon: TrayIcon::Paused,
                    line: "Пауза".into(),
                    pause: PauseItem::Resume,
                    open_folder: true,
                },
            },
            Case {
                name: "paused with missing reason treated as guard stop",
                input: TrayInput {
                    status: AgentStatus {
                        paused: true,
                        reason: None,
                        ..Default::default()
                    },
                    ..TrayInput::synced(t0)
                },
                expected: TrayView {
                    icon: TrayIcon::Error,
                    line: "Остановлено: нужна проверка".into(),
                    pause: PauseItem::Disabled,
                    open_folder: true,
                },
            },
            Case {
                name: "paused with whitespace reason treated as guard stop",
                input: TrayInput {
                    status: AgentStatus {
                        paused: true,
                        reason: Some("   ".into()),
                        ..Default::default()
                    },
                    ..TrayInput::synced(t0)
                },
                expected: TrayView {
                    icon: TrayIcon::Error,
                    line: "Остановлено: нужна проверка".into(),
                    pause: PauseItem::Disabled,
                    open_folder: true,
                },
            },
            Case {
                name: "guard stop (non-user pause reason)",
                input: TrayInput {
                    status: AgentStatus {
                        paused: true,
                        reason: Some("mass deletion guard: 120 files".into()),
                        ..Default::default()
                    },
                    ..TrayInput::synced(t0)
                },
                expected: TrayView {
                    icon: TrayIcon::Error,
                    line: "Остановлено: нужна проверка".into(),
                    pause: PauseItem::Disabled,
                    open_folder: true,
                },
            },
            Case {
                name: "hub offline without last_error",
                input: TrayInput {
                    status: AgentStatus {
                        last_cycle: Some(LastCycle {
                            failed: false,
                            offline: true,
                        }),
                        last_error: None,
                        pending_upload_files: 2,
                        ..Default::default()
                    },
                    ..TrayInput::synced(t0)
                },
                expected: TrayView {
                    icon: TrayIcon::Paused,
                    line: "Нет связи с хабом".into(),
                    pause: PauseItem::Pause,
                    open_folder: true,
                },
            },
            Case {
                name: "last_error beats hub offline",
                input: TrayInput {
                    status: AgentStatus {
                        last_cycle: Some(LastCycle {
                            failed: true,
                            offline: true,
                        }),
                        last_error: Some("token expired\nstack trace".into()),
                        ..Default::default()
                    },
                    ..TrayInput::synced(t0)
                },
                expected: TrayView {
                    icon: TrayIcon::Error,
                    line: "Ошибка: token expired".into(),
                    pause: PauseItem::Pause,
                    open_folder: true,
                },
            },
            Case {
                name: "error truncated at 60 ASCII chars",
                input: TrayInput {
                    status: AgentStatus {
                        last_error: Some(long_ascii),
                        ..Default::default()
                    },
                    ..TrayInput::synced(t0)
                },
                expected: TrayView {
                    icon: TrayIcon::Error,
                    line: expected_ascii,
                    pause: PauseItem::Pause,
                    open_folder: true,
                },
            },
            Case {
                name: "error truncated at 60 Cyrillic chars",
                input: TrayInput {
                    status: AgentStatus {
                        last_error: Some(long_cyrillic),
                        ..Default::default()
                    },
                    ..TrayInput::synced(t0)
                },
                expected: TrayView {
                    icon: TrayIcon::Error,
                    line: expected_cyrillic,
                    pause: PauseItem::Pause,
                    open_folder: true,
                },
            },
            Case {
                name: "error exactly 60 chars not truncated",
                input: TrayInput {
                    status: AgentStatus {
                        last_error: Some(exact_60),
                        ..Default::default()
                    },
                    ..TrayInput::synced(t0)
                },
                expected: TrayView {
                    icon: TrayIcon::Error,
                    line: expected_exact_60,
                    pause: PauseItem::Pause,
                    open_folder: true,
                },
            },
            Case {
                name: "pending downloads beat pending uploads",
                input: TrayInput {
                    status: AgentStatus {
                        pending_download_files: 1,
                        pending_upload_files: 5,
                        ..Default::default()
                    },
                    ..TrayInput::synced(t0)
                },
                expected: TrayView {
                    icon: TrayIcon::Sync,
                    line: "Загрузка 1 файл".into(),
                    pause: PauseItem::Pause,
                    open_folder: true,
                },
            },
            Case {
                name: "pending downloads plural 2",
                input: TrayInput {
                    status: AgentStatus {
                        pending_download_files: 2,
                        ..Default::default()
                    },
                    ..TrayInput::synced(t0)
                },
                expected: TrayView {
                    icon: TrayIcon::Sync,
                    line: "Загрузка 2 файла".into(),
                    pause: PauseItem::Pause,
                    open_folder: true,
                },
            },
            Case {
                name: "pending uploads plural 5",
                input: TrayInput {
                    status: AgentStatus {
                        pending_upload_files: 5,
                        ..Default::default()
                    },
                    ..TrayInput::synced(t0)
                },
                expected: TrayView {
                    icon: TrayIcon::Sync,
                    line: "Выгрузка 5 файлов".into(),
                    pause: PauseItem::Pause,
                    open_folder: true,
                },
            },
            Case {
                name: "short running_cycle <= 2s stays synced to avoid blinking",
                input: TrayInput {
                    status: AgentStatus {
                        running_cycle: true,
                        ..Default::default()
                    },
                    running_cycle_since: Some(t0),
                    now: t_short,
                    ..TrayInput::synced(t_short)
                },
                expected: TrayView {
                    icon: TrayIcon::Ok,
                    line: "Синхронизировано".into(),
                    pause: PauseItem::Pause,
                    open_folder: true,
                },
            },
            Case {
                name: "running_cycle > 2s shows syncing",
                input: TrayInput {
                    status: AgentStatus {
                        running_cycle: true,
                        ..Default::default()
                    },
                    running_cycle_since: Some(t0),
                    now: t_long,
                    ..TrayInput::synced(t_long)
                },
                expected: TrayView {
                    icon: TrayIcon::Sync,
                    line: "Синхронизация…".into(),
                    pause: PauseItem::Pause,
                    open_folder: true,
                },
            },
            Case {
                name: "idle synced",
                input: TrayInput::synced(t0),
                expected: TrayView {
                    icon: TrayIcon::Ok,
                    line: "Синхронизировано".into(),
                    pause: PauseItem::Pause,
                    open_folder: true,
                },
            },
        ];

        for case in cases {
            let got = derive(&case.input);
            assert_eq!(got, case.expected, "case: {}", case.name);
        }
    }

    #[test]
    fn throttler_limits_download_progress_stream_to_once_per_500ms_with_trailing_update() {
        let t0 = Instant::now();
        let mut throttler = TrayThrottler::new(THROTTLE_INTERVAL);
        let mut emitted: Vec<(Duration, TrayView)> = Vec::new();
        let mut last_view = derive(&TrayInput::synced(t0));

        // Stream of 20 download_progress updates, 50ms apart (0ms .. 950ms).
        for step in 0..20u64 {
            let elapsed = Duration::from_millis(step * 50);
            let now = t0 + elapsed;
            let remaining = 20 - step;
            let input = TrayInput {
                status: AgentStatus {
                    pending_download_files: remaining,
                    ..Default::default()
                },
                ..TrayInput::synced(now)
            };
            last_view = derive(&input);
            if let Some(v) = throttler.push(last_view.clone(), now) {
                emitted.push((elapsed, v));
            }
        }

        // At 0ms (20 files) and 500ms (10 files) -> only 2 updates emitted during 0..950ms.
        assert_eq!(emitted.len(), 2);
        assert_eq!(emitted[0].0, Duration::from_millis(0));
        assert_eq!(emitted[0].1.line, "Загрузка 20 файлов");
        assert_eq!(emitted[1].0, Duration::from_millis(500));
        assert_eq!(emitted[1].1.line, "Загрузка 10 файлов");

        // Next flush scheduled at 1000ms (same push-after-timeout path used by mod.rs).
        let flush_at = throttler.next_flush_at().unwrap();
        assert_eq!(flush_at, t0 + Duration::from_millis(1000));
        assert_eq!(
            throttler.push(last_view.clone(), t0 + Duration::from_millis(999)),
            None
        );

        let trailing = throttler.push(last_view, flush_at).unwrap();
        assert_eq!(trailing.line, "Загрузка 1 файл");
        assert_eq!(throttler.next_flush_at(), None);

        // Consecutive identical view does not emit again.
        assert_eq!(
            throttler.push(trailing, t0 + Duration::from_millis(2000)),
            None
        );
    }

    #[test]
    fn throttler_cancels_pending_when_view_reverts_to_last_emitted() {
        let t0 = Instant::now();
        let mut throttler = TrayThrottler::new(THROTTLE_INTERVAL);

        let v_ok = derive(&TrayInput::synced(t0));
        let v_sync = derive(&TrayInput {
            status: AgentStatus {
                pending_download_files: 2,
                ..Default::default()
            },
            ..TrayInput::synced(t0)
        });

        assert_eq!(throttler.push(v_ok.clone(), t0), Some(v_ok.clone()));
        assert_eq!(
            throttler.push(v_sync, t0 + Duration::from_millis(100)),
            None
        );
        assert!(throttler.next_flush_at().is_some());

        // Reverts back to already-displayed state before 500ms expires.
        assert_eq!(
            throttler.push(v_ok.clone(), t0 + Duration::from_millis(200)),
            None
        );
        assert_eq!(throttler.next_flush_at(), None);
        assert_eq!(throttler.push(v_ok, t0 + Duration::from_millis(600)), None);
    }

    #[test]
    fn status_json_treats_absent_fields_as_zero_or_null() {
        let empty = AgentStatus::from_status_json(&json!({}));
        assert_eq!(empty, AgentStatus::default());

        let full = AgentStatus::from_status_json(&json!({
            "paused": true,
            "reason": "paused by user",
            "running_cycle": true,
            "last_error": "network error",
            "last_cycle": { "failed": true, "offline": true },
            "pending_download_files": 4,
            "pending_upload_files": 7,
            "root": "/home/vlad/qspace"
        }));
        assert!(full.paused);
        assert_eq!(full.reason.as_deref(), Some("paused by user"));
        assert!(full.running_cycle);
        assert_eq!(full.last_error.as_deref(), Some("network error"));
        assert_eq!(
            full.last_cycle,
            Some(LastCycle {
                failed: true,
                offline: true
            })
        );
        assert_eq!(full.pending_download_files, 4);
        assert_eq!(full.pending_upload_files, 7);
        assert_eq!(full.root.as_deref(), Some("/home/vlad/qspace"));
    }

    #[test]
    fn real_service_events_update_state_and_refresh_policy() {
        let t0 = Instant::now();
        let mut state = TrayState {
            configured: true,
            service_running: true,
            root: Some("/home/user/Q Space".into()),
            ..Default::default()
        };

        assert_eq!(
            state.apply_event(&json!({"event": "cycle_started"}), t0),
            EventRefresh::Immediate
        );
        assert_eq!(
            state.next_running_cycle_deadline(t0),
            Some(t0 + Duration::from_millis(2001))
        );
        assert_eq!(
            derive(&state.as_input(t0 + Duration::from_secs(2))).icon,
            TrayIcon::Ok
        );
        assert_eq!(
            derive(&state.as_input(t0 + Duration::from_millis(2001))).line,
            "Синхронизация…"
        );

        // Progress events carry bytes only, never overwrite file counts.
        assert_eq!(
            state.apply_event(
                &json!({"event": "download_progress", "hash": "abc", "done_bytes": 100, "total_bytes": 9_961_472}),
                t0 + Duration::from_millis(500),
            ),
            EventRefresh::ProgressThrottled
        );
        assert_eq!(state.status.pending_download_files, 0);

        // Hard cycle failure ends running_cycle without cycle_finished.
        assert_eq!(
            state.apply_event(
                &json!({"event": "error", "message": "disk full"}),
                t0 + Duration::from_secs(3),
            ),
            EventRefresh::Immediate
        );
        assert!(!state.status.running_cycle);
        assert_eq!(state.running_cycle_since, None);
        assert_eq!(state.status.last_error.as_deref(), Some("disk full"));

        // Healthy cycle_finished clears error and pending counters.
        state.status.pending_download_files = 4;
        state.status.pending_upload_files = 2;
        assert_eq!(
            state.apply_event(
                &json!({"event": "cycle_finished", "failed": false, "offline": false}),
                t0 + Duration::from_secs(4),
            ),
            EventRefresh::Immediate
        );
        assert_eq!(state.status.pending_download_files, 0);
        assert_eq!(state.status.pending_upload_files, 0);
        assert_eq!(state.status.last_error, None);

        // Paused with explicit null overwrites stale guard reason.
        state.status.reason = Some("mass deletion guard".into());
        assert_eq!(
            state.apply_event(
                &json!({"event": "paused", "reason": null}),
                t0 + Duration::from_secs(5),
            ),
            EventRefresh::Immediate
        );
        assert!(state.status.paused);
        assert_eq!(state.status.reason, None);
    }

    #[test]
    fn rpc_error_persists_until_later_of_status_or_10s_and_clears_on_disconnect() {
        let t0 = Instant::now();
        let mut state = TrayState {
            configured: true,
            service_running: true,
            root: Some("/home/user/Q Space".into()),
            ..Default::default()
        };

        // Case 1: status arrives early (at 1s) -> error stays until 10s.
        state.set_rpc_error("rpc timeout".into(), t0);
        state.apply_snapshot(&json!({}), t0 + Duration::from_secs(1));
        assert_eq!(
            derive(&state.as_input(t0 + Duration::from_secs(9))).line,
            "Ошибка: rpc timeout"
        );
        assert_eq!(
            state.next_rpc_error_deadline(t0 + Duration::from_secs(9)),
            Some(t0 + Duration::from_secs(10))
        );
        assert_eq!(
            derive(&state.as_input(t0 + Duration::from_secs(10))).line,
            "Синхронизировано"
        );

        // Case 2: no status for 15s -> error stays until status arrives at 15s, then clears at once.
        let t1 = t0 + Duration::from_secs(20);
        state.set_rpc_error("busy".into(), t1);
        assert_eq!(
            derive(&state.as_input(t1 + Duration::from_secs(15))).line,
            "Ошибка: busy"
        );
        state.apply_snapshot(&json!({}), t1 + Duration::from_secs(15));
        assert_eq!(
            derive(&state.as_input(t1 + Duration::from_secs(15))).line,
            "Синхронизировано"
        );

        // Case 3: disconnect clears rpc_error immediately.
        let t2 = t0 + Duration::from_secs(40);
        state.set_rpc_error("rpc failed".into(), t2);
        state.on_disconnected();
        assert_eq!(
            derive(&state.as_input(t2 + Duration::from_secs(1))).line,
            "Служба не запущена"
        );
    }

    #[test]
    fn is_safe_to_resume_only_allows_exact_user_pause_or_not_paused() {
        assert!(is_safe_to_resume(&json!({"paused": false})));
        assert!(is_safe_to_resume(
            &json!({"paused": true, "reason": "paused by user"})
        ));
        assert!(!is_safe_to_resume(
            &json!({"paused": true, "reason": "mass deletion guard: 50 files"})
        ));
        assert!(!is_safe_to_resume(&json!({"paused": true, "reason": null})));
        assert!(!is_safe_to_resume(&json!({"paused": true, "reason": ""})));
        assert!(!is_safe_to_resume(&json!({"paused": true})));
    }

    #[test]
    fn status_refresh_coordinator_single_in_flight_dirty_and_stale_discard() {
        let t0 = Instant::now();
        let mut coord = StatusRefreshCoordinator::new();
        coord.on_connected(t0);

        let g1 = coord
            .on_event(EventRefresh::Immediate, t0 + Duration::from_millis(10))
            .unwrap();

        // Event 2 while g1 is in flight marks dirty, does NOT start a second request.
        assert_eq!(
            coord.on_event(EventRefresh::Immediate, t0 + Duration::from_millis(20)),
            None
        );

        // g1 finishes at t0+30ms: stale (< current gen) and not starved (< 2s) -> discarded, starts g2.
        let dec1 = coord.finish_ok(g1, t0 + Duration::from_millis(30));
        assert!(!dec1.accept);
        let g2 = dec1.next.expect("must start follow-up refresh");
        assert!(g2.gen_id > g1.gen_id);
        assert_eq!(g2.conn_id, g1.conn_id);

        // g2 finishes with no newer events -> accepted, no follow-up.
        let dec2 = coord.finish_ok(g2, t0 + Duration::from_millis(40));
        assert!(dec2.accept);
        assert_eq!(dec2.next, None);

        // Failed request clears in-flight and dirty; retried by next event.
        let g3 = coord
            .on_event(EventRefresh::Immediate, t0 + Duration::from_millis(50))
            .unwrap();
        assert_eq!(
            coord.on_event(EventRefresh::Immediate, t0 + Duration::from_millis(60)),
            None
        );
        coord.finish_err(g3);
        let g4 = coord.on_event(EventRefresh::Immediate, t0 + Duration::from_millis(70));
        assert!(g4.is_some());
    }

    #[test]
    fn status_refresh_coordinator_anti_starvation_accepts_every_2s() {
        let t0 = Instant::now();
        let mut coord = StatusRefreshCoordinator::new();
        coord.on_connected(t0);

        let mut in_flight = coord
            .on_event(EventRefresh::Immediate, t0 + Duration::from_millis(100))
            .unwrap();

        // Faster event arrives before reply at 500ms -> discarded.
        assert_eq!(
            coord.on_event(EventRefresh::Immediate, t0 + Duration::from_millis(400)),
            None
        );
        let d1 = coord.finish_ok(in_flight, t0 + Duration::from_millis(500));
        assert!(!d1.accept);
        in_flight = d1.next.unwrap();

        // Another faster event arrives before reply at 2000ms -> starved (>= 2s), MUST accept!
        assert_eq!(
            coord.on_event(EventRefresh::Immediate, t0 + Duration::from_millis(1900)),
            None
        );
        let d2 = coord.finish_ok(in_flight, t0 + Duration::from_millis(2000));
        assert!(d2.accept);
        assert!(d2.next.is_some());
    }

    #[test]
    fn status_refresh_coordinator_throttles_progress_events_to_2s() {
        let t0 = Instant::now();
        let mut coord = StatusRefreshCoordinator::new();
        coord.on_connected(t0);

        let g1 = coord
            .on_event(
                EventRefresh::ProgressThrottled,
                t0 + Duration::from_millis(100),
            )
            .unwrap();
        let dec = coord.finish_ok(g1, t0 + Duration::from_millis(150));
        assert!(dec.accept);
        assert_eq!(dec.next, None);

        // Within 2s -> throttled.
        assert_eq!(
            coord.on_event(
                EventRefresh::ProgressThrottled,
                t0 + Duration::from_millis(2099)
            ),
            None
        );

        // At >= 2s -> allowed.
        assert!(
            coord
                .on_event(
                    EventRefresh::ProgressThrottled,
                    t0 + Duration::from_millis(2100)
                )
                .is_some()
        );
    }

    #[test]
    fn progress_event_while_request_in_flight_accepts_reply_and_does_not_re_request_before_2s() {
        let t0 = Instant::now();
        let mut coord = StatusRefreshCoordinator::new();
        coord.on_connected(t0);

        let tok = coord
            .on_event(
                EventRefresh::ProgressThrottled,
                t0 + Duration::from_millis(100),
            )
            .unwrap();

        // Another progress event arrives while the status RPC is in flight.
        assert_eq!(
            coord.on_event(
                EventRefresh::ProgressThrottled,
                t0 + Duration::from_millis(150),
            ),
            None
        );

        // Reply MUST be accepted and MUST NOT fire a back-to-back request.
        let dec = coord.finish_ok(tok, t0 + Duration::from_millis(200));
        assert!(dec.accept);
        assert_eq!(dec.next, None);

        // Still throttled before 2s elapse from t0 + 100ms.
        assert_eq!(
            coord.on_event(
                EventRefresh::ProgressThrottled,
                t0 + Duration::from_millis(2099),
            ),
            None
        );
    }

    #[test]
    fn reply_ok_and_err_from_previous_connection_after_reconnect_ignored_and_keeps_dirty() {
        let t0 = Instant::now();
        let mut coord = StatusRefreshCoordinator::new();
        coord.on_connected(t0);

        // Slow request started on connection 1.
        let old_tok = coord
            .on_event(EventRefresh::Immediate, t0 + Duration::from_millis(50))
            .unwrap();

        // Disconnect and reconnect on connection 2.
        coord.on_disconnected();
        coord.on_connected(t0 + Duration::from_millis(100));

        // Connection 2 starts a request and marks dirty with a second event.
        let cur_tok = coord
            .on_event(EventRefresh::Immediate, t0 + Duration::from_millis(150))
            .unwrap();
        assert_ne!(cur_tok.conn_id, old_tok.conn_id);
        assert_eq!(
            coord.on_event(EventRefresh::Immediate, t0 + Duration::from_millis(200)),
            None
        );

        // Late Ok from connection 1 arrives >= 2s after reconnect (would look starved if same conn):
        // MUST be ignored and MUST NOT disturb connection 2's in_flight or dirty flags.
        let old_dec = coord.finish_ok(old_tok, t0 + Duration::from_secs(5));
        assert!(!old_dec.accept);
        assert_eq!(old_dec.next, None);

        // Late Err from connection 1 MUST NOT clear connection 2's dirty flag or in_flight.
        coord.finish_err(old_tok);

        // When connection 2's own request finishes, its dirty flag is STILL set so it triggers next!
        let cur_dec = coord.finish_ok(cur_tok, t0 + Duration::from_secs(5));
        assert!(cur_dec.next.is_some());
    }

    #[test]
    fn watch_gate_ignores_stale_connected_of_dropped_watcher() {
        let mut gate = WatchGate::new();
        let old_id = gate.start_watcher();
        assert!(gate.is_current(old_id));

        gate.drop_watcher();
        assert!(!gate.is_current(old_id));

        let new_id = gate.start_watcher();
        assert_ne!(old_id, new_id);
        assert!(!gate.is_current(old_id));
        assert!(gate.is_current(new_id));
    }

    #[test]
    fn info_poll_backoff_advances_and_resets() {
        let mut backoff = InfoPollBackoff::default_schedule();
        assert_eq!(backoff.peek_delay(), Duration::from_secs(5));
        assert_eq!(backoff.next_delay(), Duration::from_secs(5));
        assert_eq!(backoff.next_delay(), Duration::from_secs(15));
        assert_eq!(backoff.next_delay(), Duration::from_secs(30));
        assert_eq!(backoff.next_delay(), Duration::from_secs(60));
        assert_eq!(backoff.next_delay(), Duration::from_secs(60));
        backoff.reset();
        assert_eq!(backoff.next_delay(), Duration::from_secs(5));
    }

    #[test]
    fn older_status_reply_after_fresh_status_is_ignored() {
        let t0 = Instant::now();
        let mut coord = StatusRefreshCoordinator::new();
        coord.on_connected(t0);

        let old_tok = coord
            .on_event(EventRefresh::Immediate, t0 + Duration::from_millis(50))
            .unwrap();

        // safe_resume delivers a FreshStatus before old_tok returns.
        coord.on_fresh_status(t0 + Duration::from_millis(80));

        let dec = coord.finish_ok(old_tok, t0 + Duration::from_millis(100));
        assert!(!dec.accept);
    }

    #[test]
    fn pause_code_table_for_is_safe_to_resume_and_tray_derive() {
        let t0 = Instant::now();

        struct Case {
            name: &'static str,
            status_json: Value,
            expected_safe: bool,
            expected_icon: TrayIcon,
            expected_line: &'static str,
            expected_pause: PauseItem,
        }

        let cases = vec![
            Case {
                name: "pause.code == user (with non-matching reason)",
                status_json: json!({
                    "paused": true,
                    "reason": "localized pause text",
                    "pause": { "id": "p-1", "code": "user", "restorable": false }
                }),
                expected_safe: true,
                expected_icon: TrayIcon::Paused,
                expected_line: "Пауза",
                expected_pause: PauseItem::Resume,
            },
            Case {
                name: "pause.code == root_empty",
                status_json: json!({
                    "paused": true,
                    "reason": "root empty",
                    "pause": { "id": "p-2", "code": "root_empty", "restorable": true }
                }),
                expected_safe: false,
                expected_icon: TrayIcon::Error,
                expected_line: "Остановлено: нужна проверка",
                expected_pause: PauseItem::Disabled,
            },
            Case {
                name: "pause.code == local_files_missing",
                status_json: json!({
                    "paused": true,
                    "reason": "missing 40 of 50",
                    "pause": { "id": "p-3", "code": "local_files_missing", "restorable": true, "files": 40, "of": 50 }
                }),
                expected_safe: false,
                expected_icon: TrayIcon::Error,
                expected_line: "Остановлено: нужна проверка",
                expected_pause: PauseItem::Disabled,
            },
            Case {
                name: "pause.code == hub_deletes_many",
                status_json: json!({
                    "paused": true,
                    "reason": "hub deletes 40 of 50",
                    "pause": { "id": "p-4", "code": "hub_deletes_many", "restorable": false, "files": 40, "of": 50 }
                }),
                expected_safe: false,
                expected_icon: TrayIcon::Error,
                expected_line: "Остановлено: нужна проверка",
                expected_pause: PauseItem::Disabled,
            },
            Case {
                name: "pause.code == root_changed",
                status_json: json!({
                    "paused": true,
                    "reason": "root changed",
                    "pause": { "id": "p-5", "code": "root_changed", "restorable": false }
                }),
                expected_safe: false,
                expected_icon: TrayIcon::Error,
                expected_line: "Остановлено: нужна проверка",
                expected_pause: PauseItem::Disabled,
            },
            Case {
                name: "pause.code == other (even if reason is paused by user)",
                status_json: json!({
                    "paused": true,
                    "reason": "paused by user",
                    "pause": { "id": "p-6", "code": "other", "restorable": false }
                }),
                expected_safe: false,
                expected_icon: TrayIcon::Error,
                expected_line: "Остановлено: нужна проверка",
                expected_pause: PauseItem::Disabled,
            },
            Case {
                name: "no pause field, reason == paused by user (legacy agent)",
                status_json: json!({
                    "paused": true,
                    "reason": "paused by user"
                }),
                expected_safe: true,
                expected_icon: TrayIcon::Paused,
                expected_line: "Пауза",
                expected_pause: PauseItem::Resume,
            },
            Case {
                name: "pause is null, reason == paused by user (legacy fallback)",
                status_json: json!({
                    "paused": true,
                    "reason": "paused by user",
                    "pause": null
                }),
                expected_safe: true,
                expected_icon: TrayIcon::Paused,
                expected_line: "Пауза",
                expected_pause: PauseItem::Resume,
            },
            Case {
                name: "no pause field, guard reason (legacy agent)",
                status_json: json!({
                    "paused": true,
                    "reason": "mass deletion guard: 12 files"
                }),
                expected_safe: false,
                expected_icon: TrayIcon::Error,
                expected_line: "Остановлено: нужна проверка",
                expected_pause: PauseItem::Disabled,
            },
            Case {
                name: "no pause field, null reason (legacy fail-closed)",
                status_json: json!({
                    "paused": true,
                    "reason": null
                }),
                expected_safe: false,
                expected_icon: TrayIcon::Error,
                expected_line: "Остановлено: нужна проверка",
                expected_pause: PauseItem::Disabled,
            },
        ];

        for c in cases {
            assert_eq!(
                is_safe_to_resume(&c.status_json),
                c.expected_safe,
                "is_safe_to_resume failed for {}",
                c.name
            );
            let parsed = AgentStatus::from_status_json(&c.status_json);
            let view = derive(&TrayInput {
                status: parsed,
                ..TrayInput::synced(t0)
            });
            assert_eq!(view.icon, c.expected_icon, "icon for {}", c.name);
            assert_eq!(view.line, c.expected_line, "line for {}", c.name);
            assert_eq!(view.pause, c.expected_pause, "pause item for {}", c.name);
        }

        // Stream events `paused` / `resumed` carry and clear `pause.code`
        let mut st = TrayState {
            configured: true,
            service_running: true,
            root: Some("/home/u/QSpace".into()),
            ..Default::default()
        };
        st.apply_event(
            &json!({
                "event": "paused",
                "reason": "custom user pause",
                "pause": { "id": "p-ev", "code": "user", "restorable": false }
            }),
            t0,
        );
        assert_eq!(derive(&st.as_input(t0)).line, "Пауза");
        assert_eq!(derive(&st.as_input(t0)).pause, PauseItem::Resume);

        st.apply_event(
            &json!({
                "event": "paused",
                "reason": "paused by user",
                "pause": { "id": "p-ev2", "code": "local_files_missing", "restorable": true }
            }),
            t0,
        );
        assert_eq!(derive(&st.as_input(t0)).line, "Остановлено: нужна проверка");
        assert_eq!(derive(&st.as_input(t0)).pause, PauseItem::Disabled);

        st.apply_event(&json!({ "event": "resumed" }), t0);
        assert_eq!(derive(&st.as_input(t0)).line, "Синхронизировано");
    }

    fn in_secs(secs: i64) -> SystemTime {
        if secs >= 0 {
            SystemTime::now() + Duration::from_secs(secs as u64)
        } else {
            SystemTime::now() - Duration::from_secs((-secs) as u64)
        }
    }

    #[test]
    fn parse_iso_utc_reads_service_timestamps() {
        let at = |s: &str| parse_iso_utc(s).map(|t| t.duration_since(UNIX_EPOCH).unwrap().as_secs());
        assert_eq!(at("1970-01-01T00:00:00Z"), Some(0));
        assert_eq!(at("2026-12-22T10:00:00Z"), Some(1_797_933_600));
        assert_eq!(at("2026-12-22T10:00:00.250Z"), Some(1_797_933_600));
        assert_eq!(at("2026-12-22T10:00:00+00:00"), Some(1_797_933_600));
        // leap day
        assert_eq!(at("2028-02-29T00:00:00Z"), Some(1_835_395_200));
        // any offset is honoured
        assert_eq!(at("2026-12-22T13:00:00+03:00"), Some(1_797_933_600));
        assert_eq!(at("2026-12-22T13:00:00+0300"), Some(1_797_933_600));
        assert_eq!(at("2026-12-22T13:00:00+03"), Some(1_797_933_600));
        assert_eq!(at("2026-12-22T05:00:00-05:00"), Some(1_797_933_600));
        assert_eq!(at("2026-12-22T15:30:00+05:30"), Some(1_797_933_600));
        assert_eq!(at("2026-12-22T10:00:00.5+00:00"), Some(1_797_933_600));
        for bad in ["", "tomorrow", "2026-12-22", "2026-13-01T00:00:00Z", "2026-12-22T25:00:00Z", "2026-12-22T10:00:00", "2026-12-22T10:00:00+25:00", "2026-12-22T10:00:00+3"] {
            assert_eq!(parse_iso_utc(bad), None, "{bad}");
        }
    }

    #[test]
    fn status_json_reads_cleanup_until() {
        let on = AgentStatus::from_status_json(&serde_json::json!({ "cleanup_until": "2026-12-22T10:00:00Z" }));
        assert_eq!(
            on.cleanup_until.map(|t| t.duration_since(UNIX_EPOCH).unwrap().as_secs()),
            Some(1_797_933_600)
        );
        let off = AgentStatus::from_status_json(&serde_json::json!({ "cleanup_until": null }));
        assert_eq!(off.cleanup_until, None);
        let missing = AgentStatus::from_status_json(&serde_json::json!({ "paused": false }));
        assert_eq!(missing.cleanup_until, None);
        let junk = AgentStatus::from_status_json(&serde_json::json!({ "cleanup_until": 5 }));
        assert_eq!(junk.cleanup_until, None);
    }

    #[test]
    fn tray_is_red_while_cleanup_until_is_in_the_future() {
        let now = Instant::now();
        let mut state = TrayState {
            configured: true,
            service_running: true,
            ..TrayState::default()
        };
        state.status.cleanup_until = Some(in_secs(600));
        let view = derive(&state.as_input(now));
        assert_eq!(view.icon, TrayIcon::Cleanup);
        assert_eq!(view.pause, PauseItem::Pause);
        assert!(state.next_cleanup_deadline(now).is_some());

        // Expired: back to the normal state.
        state.status.cleanup_until = Some(in_secs(-5));
        let view = derive(&state.as_input(now));
        assert_eq!(view.icon, TrayIcon::Ok);
        assert!(state.next_cleanup_deadline(now).is_none());

        // Off.
        state.status.cleanup_until = None;
        assert_eq!(derive(&state.as_input(now)).icon, TrayIcon::Ok);
    }

    #[test]
    fn cleanup_does_not_hide_a_guard_stop_or_a_user_pause_or_an_error() {
        let now = Instant::now();
        let mut state = TrayState {
            configured: true,
            service_running: true,
            ..TrayState::default()
        };
        state.status.cleanup_until = Some(in_secs(600));
        state.status.paused = true;
        state.status.pause_code = Some("local_files_missing".into());
        let guard = derive(&state.as_input(now));
        assert_eq!(guard.icon, TrayIcon::Error);

        state.status.pause_code = Some("user".into());
        let paused = derive(&state.as_input(now));
        assert_eq!(paused.icon, TrayIcon::Paused);
        assert_eq!(paused.line, "Пауза. Режим уборки включён");
        assert_eq!(paused.pause, PauseItem::Resume);

        state.status.paused = false;
        state.status.pause_code = None;
        state.status.last_error = Some("disk full".into());
        assert_eq!(derive(&state.as_input(now)).icon, TrayIcon::Error);
    }

    #[test]
    fn cleanup_is_not_shown_for_an_unconfigured_computer_or_stopped_service() {
        let now = Instant::now();
        let mut state = TrayState::default();
        state.status.cleanup_until = Some(in_secs(600));
        assert_eq!(derive(&state.as_input(now)).icon, TrayIcon::Paused);
        state.configured = true;
        assert_eq!(derive(&state.as_input(now)).line, "Служба не запущена");
    }

    #[test]
    fn cleanup_changed_event_turns_the_state_on_and_off() {
        let now = Instant::now();
        let mut state = TrayState {
            configured: true,
            service_running: true,
            ..TrayState::default()
        };
        let until = "2999-01-01T00:00:00Z";
        let r = state.apply_event(&serde_json::json!({ "event": "cleanup_changed", "cleanup_until": until }), now);
        assert_eq!(r, EventRefresh::Immediate);
        assert_eq!(derive(&state.as_input(now)).icon, TrayIcon::Cleanup);
        state.apply_event(&serde_json::json!({ "event": "cleanup_changed", "cleanup_until": null }), now);
        assert_eq!(derive(&state.as_input(now)).icon, TrayIcon::Ok);
    }
}

#[cfg(test)]
mod held_folder_tests {
    use super::*;
    use serde_json::json;

    fn view(status: Value) -> TrayView {
        let mut input = TrayInput::synced(Instant::now());
        input.status = AgentStatus::from_status_json(&status);
        derive(&input)
    }

    fn held(n: usize) -> Value {
        let list: Vec<Value> = (0..n)
            .map(|i| json!({ "name": format!("П{i}"), "path": format!("Общее/П{i}"), "code": "folder_shared", "kind": "folder" }))
            .collect();
        json!({ "held": list })
    }

    #[test]
    fn synced_line_names_the_held_folders() {
        for (n, line) in [
            (1, "Синхронизировано, кроме 1 папки"),
            (2, "Синхронизировано, кроме 2 папок"),
            (5, "Синхронизировано, кроме 5 папок"),
            (11, "Синхронизировано, кроме 11 папок"),
            (21, "Синхронизировано, кроме 21 папки"),
        ] {
            assert_eq!(view(held(n)).line, line, "{n}");
        }
        assert_eq!(
            view(json!({ "status": held(1) })).line,
            "Синхронизировано, кроме 1 папки"
        );
    }

    #[test]
    fn a_held_item_that_may_be_a_file_is_not_called_a_folder() {
        for (n, line) in [
            (1, "Синхронизировано, кроме 1 папки или файла"),
            (2, "Синхронизировано, кроме 2 папок и файлов"),
        ] {
            let list: Vec<Value> = (0..n).map(|i| json!({ "name": format!("{i}") })).collect();
            assert_eq!(view(json!({ "held": list })).line, line, "{n}");
        }
    }

    #[test]
    fn read_only_cloud_is_a_qualification_not_a_sync_error() {
        let mut status = json!({"refused": [{"op": "ReadOnlyCloud", "path": ""}]});
        let idle = view(json!({"status": status}));
        assert_eq!(idle.icon, TrayIcon::Ok);
        assert_eq!(idle.line, "Есть папки только для чтения. Изменения в них остаются на устройстве");
        status["held"] = held(1)["held"].clone();
        assert_eq!(view(status).line, "Синхронизировано, кроме 1 папки");
        assert_eq!(view(json!({"refused": [{"op": "Other"}]})).line, "Синхронизировано");
    }

    #[test]
    fn without_held_folders_the_line_is_unchanged() {
        for status in [
            json!({}),
            json!({ "held": null }),
            json!({ "held": [] }),
            json!({ "held": "x" }),
            json!({ "held": [null, {}, { "name": "" }, { "path": "/" }, 3] }),
        ] {
            assert_eq!(view(status.clone()).line, "Синхронизировано", "{status}");
        }
        assert_eq!(
            view(json!({ "held": [{ "path": "a/b" }] })).line,
            "Синхронизировано, кроме 1 папки или файла"
        );
    }

    #[test]
    fn other_states_keep_their_words() {
        let mut status = held(2);
        status["pending_upload_files"] = json!(1);
        assert!(view(status).line.starts_with("Выгрузка "));
        let mut status = held(2);
        status["paused"] = json!(true);
        status["pause"] = json!({ "code": "user" });
        assert!(!view(status).line.contains("кроме"));
    }
}
