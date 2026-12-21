use std::time::{Duration, Instant};

use serde_json::Value;

pub const SYNC_RUNNING_GRACE: Duration = Duration::from_secs(2);
pub const THROTTLE_INTERVAL: Duration = Duration::from_millis(500);
pub const MAX_ERROR_CHARS: usize = 60;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TrayIcon {
    Ok,
    Sync,
    Paused,
    Error,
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
    pub running_cycle: bool,
    pub last_error: Option<String>,
    pub last_cycle: Option<LastCycle>,
    pub pending_download_files: u64,
    pub pending_upload_files: u64,
    pub root: Option<String>,
}

impl AgentStatus {
    pub fn from_status_json(val: &Value) -> Self {
        let obj = val.get("status").filter(|v| v.is_object()).unwrap_or(val);

        let paused = obj.get("paused").and_then(Value::as_bool).unwrap_or(false);
        let reason = obj
            .get("reason")
            .and_then(Value::as_str)
            .map(ToOwned::to_owned);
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

        Self {
            paused,
            reason,
            running_cycle,
            last_error,
            last_cycle,
            pending_download_files,
            pending_upload_files,
            root,
        }
    }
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

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TrayInput {
    pub configured: bool,
    pub service_running: bool,
    pub status: AgentStatus,
    pub root: Option<String>,
    pub action_error: Option<String>,
    pub running_cycle_since: Option<Instant>,
    pub now: Instant,
}

impl TrayInput {
    pub fn synced(now: Instant) -> Self {
        Self {
            configured: true,
            service_running: true,
            status: AgentStatus::default(),
            root: Some("/home/user/Q Space".to_string()),
            action_error: None,
            running_cycle_since: None,
            now,
        }
    }
}

/// Pure mutable state held by the tray coordinator, reduced from `info` and `WatchEvent`s.
#[derive(Debug, Clone, Default)]
pub struct TrayState {
    pub configured: bool,
    pub service_running: bool,
    pub status: AgentStatus,
    pub root: Option<String>,
    pub action_error: Option<String>,
    pub running_cycle_since: Option<Instant>,
}

impl TrayState {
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
    }

    /// Applies an incremental watch event. Returns `true` when the caller should
    /// fetch a fresh `status` snapshot to fill fields not present in the event.
    pub fn apply_event(&mut self, val: &Value, now: Instant) -> bool {
        let event = val.get("event").and_then(Value::as_str).unwrap_or("");
        match event {
            "status" => {
                self.apply_snapshot(val, now);
                false
            }
            "cycle_started" => {
                self.status.running_cycle = true;
                if self.running_cycle_since.is_none() {
                    self.running_cycle_since = Some(now);
                }
                false
            }
            "cycle_finished" => {
                self.status.running_cycle = false;
                self.running_cycle_since = None;
                if let Some(lc) = val.get("last_cycle").and_then(parse_last_cycle) {
                    self.status.last_cycle = Some(lc);
                } else if val.get("offline").is_some() || val.get("failed").is_some() {
                    self.status.last_cycle = parse_last_cycle(val);
                }
                if let Some(err) = val.get("error").and_then(Value::as_str) {
                    self.status.last_error = if err.trim().is_empty() {
                        None
                    } else {
                        Some(err.to_string())
                    };
                }
                true
            }
            "paused" => {
                self.status.paused = true;
                if let Some(reason) = val.get("reason").and_then(Value::as_str) {
                    self.status.reason = Some(reason.to_string());
                }
                false
            }
            "resumed" => {
                self.status.paused = false;
                self.status.reason = None;
                false
            }
            "download_progress" => {
                if let Some(n) = extract_pending_count(val, "pending_download_files") {
                    self.status.pending_download_files = n;
                }
                self.status.running_cycle = true;
                if self.running_cycle_since.is_none() {
                    self.running_cycle_since = Some(now);
                }
                false
            }
            "upload_progress" => {
                if let Some(n) = extract_pending_count(val, "pending_upload_files") {
                    self.status.pending_upload_files = n;
                }
                self.status.running_cycle = true;
                if self.running_cycle_since.is_none() {
                    self.running_cycle_since = Some(now);
                }
                false
            }
            "error" => {
                if let Some(msg) = val
                    .get("error")
                    .or_else(|| val.get("message"))
                    .and_then(Value::as_str)
                {
                    self.status.last_error = Some(msg.to_string());
                }
                false
            }
            _ => {
                if val.get("status").is_some_and(Value::is_object) {
                    self.apply_snapshot(val, now);
                }
                false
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

    pub fn as_input(&self, now: Instant) -> TrayInput {
        TrayInput {
            configured: self.configured,
            service_running: self.service_running,
            status: self.status.clone(),
            root: self.root.clone(),
            action_error: self.action_error.clone(),
            running_cycle_since: self.running_cycle_since,
            now,
        }
    }
}

fn extract_pending_count(val: &Value, primary_key: &str) -> Option<u64> {
    if let Some(n) = val
        .get(primary_key)
        .or_else(|| val.get("remaining_files"))
        .or_else(|| val.get("pending"))
        .and_then(Value::as_u64)
    {
        return Some(n);
    }
    if let (Some(done), Some(total)) = (
        val.get("done").and_then(Value::as_u64),
        val.get("total").and_then(Value::as_u64),
    ) {
        return Some(total.saturating_sub(done));
    }
    None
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
        if let Some(err) = non_empty(input.action_error.as_deref()) {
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

    // 3. Paused (user pause vs guard stop)
    if input.status.paused {
        let reason = non_empty(input.status.reason.as_deref());
        let is_user_pause = reason.is_none() || reason == Some("paused by user");
        if is_user_pause {
            return TrayView {
                icon: TrayIcon::Paused,
                line: "Пауза".to_string(),
                pause: PauseItem::Resume,
                open_folder,
            };
        }
        return TrayView {
            icon: TrayIcon::Error,
            line: "Остановлено: нужна проверка".to_string(),
            pause: PauseItem::Disabled,
            open_folder,
        };
    }

    let effective_error = non_empty(input.status.last_error.as_deref())
        .or_else(|| non_empty(input.action_error.as_deref()));

    // 4. Hub offline (after pause, before error; only when no last_error)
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
        line: "Синхронизировано".to_string(),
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

    pub fn flush(&mut self, now: Instant) -> Option<TrayView> {
        self.pending.as_ref()?;
        let (_, last_at) = self.last_emitted.as_ref()?;
        if now.saturating_duration_since(*last_at) < self.min_interval {
            return None;
        }
        let view = self.pending.take()?;
        if self
            .last_emitted
            .as_ref()
            .is_some_and(|(last_view, _)| *last_view == view)
        {
            return None;
        }
        self.last_emitted = Some((view.clone(), now));
        Some(view)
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
                name: "not configured",
                input: TrayInput {
                    configured: false,
                    service_running: false,
                    status: AgentStatus {
                        last_error: Some("ignored".into()),
                        ..Default::default()
                    },
                    root: None,
                    action_error: None,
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
                    configured: true,
                    service_running: false,
                    status: AgentStatus::default(),
                    root: Some("/home/user/Q Space".into()),
                    action_error: None,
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
                    configured: true,
                    service_running: false,
                    status: AgentStatus::default(),
                    root: None,
                    action_error: None,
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
                    configured: true,
                    service_running: false,
                    status: AgentStatus::default(),
                    root: Some("/home/user/Q Space".into()),
                    action_error: Some("systemd unit failed\ndetails".into()),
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
                name: "paused with empty reason treated as user pause",
                input: TrayInput {
                    status: AgentStatus {
                        paused: true,
                        reason: None,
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
            let view = derive(&input);
            if let Some(v) = throttler.push(view, now) {
                emitted.push((elapsed, v));
            }
        }

        // At 0ms (20 files) and 500ms (10 files) -> only 2 updates emitted during 0..950ms.
        assert_eq!(emitted.len(), 2);
        assert_eq!(emitted[0].0, Duration::from_millis(0));
        assert_eq!(emitted[0].1.line, "Загрузка 20 файлов");
        assert_eq!(emitted[1].0, Duration::from_millis(500));
        assert_eq!(emitted[1].1.line, "Загрузка 10 файлов");

        // Next flush scheduled at 1000ms.
        assert_eq!(
            throttler.next_flush_at(),
            Some(t0 + Duration::from_millis(1000))
        );
        assert_eq!(throttler.flush(t0 + Duration::from_millis(999)), None);

        // Trailing update at 1000ms delivers the last pending state (1 file).
        let trailing = throttler.flush(t0 + Duration::from_millis(1000)).unwrap();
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
        assert_eq!(throttler.push(v_ok, t0 + Duration::from_millis(200)), None);
        assert_eq!(throttler.next_flush_at(), None);
        assert_eq!(throttler.flush(t0 + Duration::from_millis(600)), None);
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
    fn tray_state_tracks_running_cycle_grace_and_events() {
        let t0 = Instant::now();
        let mut state = TrayState {
            configured: true,
            service_running: true,
            root: Some("/home/user/Q Space".into()),
            ..Default::default()
        };

        state.apply_event(&json!({"event": "cycle_started"}), t0);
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

        state.apply_event(
            &json!({"event": "download_progress", "pending_download_files": 3}),
            t0 + Duration::from_millis(500),
        );
        assert_eq!(
            derive(&state.as_input(t0 + Duration::from_millis(500))).line,
            "Загрузка 3 файла"
        );

        let needs_refresh = state.apply_event(
            &json!({"event": "cycle_finished", "offline": false}),
            t0 + Duration::from_secs(3),
        );
        assert!(needs_refresh);
        assert_eq!(state.running_cycle_since, None);
    }
}
