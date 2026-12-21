use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, mpsc};
use std::thread;
use std::time::Duration;

pub const TRAY_HOST_WAIT_TIMEOUT: Duration = Duration::from_secs(30);
pub const TRAY_HOST_WAIT_INTERVAL: Duration = Duration::from_secs(1);
pub const INITIAL_HOST_PROBE_BUDGET: Duration = Duration::from_millis(200);

/// Pure tray-availability decision: both the tray icon must have been built
/// AND a StatusNotifier host must be registered on the session bus.
pub fn is_tray_available(icon_built: bool, host_registered: bool) -> bool {
    icon_built && host_registered
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StartupWindowPlan {
    /// Open the main window immediately during `setup`.
    OpenNow,
    /// Stay hidden immediately because a tray host is already present.
    StayHidden,
    /// Started with `--hidden` and tray icon built, but no host yet:
    /// wait up to 30 s in the background before falling back to opening the window.
    WaitForHostThenFallback,
}

/// Pure startup policy for whether to open the main window immediately, stay
/// hidden, or wait in the background for a StatusNotifier host to come up.
pub fn plan_startup_window(
    hidden: bool,
    icon_built: bool,
    host_registered: bool,
) -> StartupWindowPlan {
    if !hidden || !icon_built {
        StartupWindowPlan::OpenNow
    } else if host_registered {
        StartupWindowPlan::StayHidden
    } else {
        StartupWindowPlan::WaitForHostThenFallback
    }
}

/// Polls `probe` immediately and then every `interval` up to `timeout`.
/// Returns `true` as soon as a host appears, or `false` once `timeout` elapses.
pub fn wait_for_tray_host<FProbe, FSleep>(
    timeout: Duration,
    interval: Duration,
    mut probe: FProbe,
    mut sleep: FSleep,
) -> bool
where
    FProbe: FnMut() -> bool,
    FSleep: FnMut(Duration),
{
    if probe() {
        return true;
    }
    let step_size = interval.max(Duration::from_millis(1));
    let mut elapsed = Duration::ZERO;
    while elapsed < timeout {
        let step = step_size.min(timeout - elapsed);
        sleep(step);
        elapsed += step;
        if probe() {
            return true;
        }
    }
    false
}

/// Queries the Linux session bus for an owner of `org.kde.StatusNotifierWatcher`
/// whose `IsStatusNotifierHostRegistered` property is `true`.
#[cfg(target_os = "linux")]
pub fn query_status_notifier_host_on_session_bus() -> bool {
    let Ok(conn) = zbus::blocking::Connection::session() else {
        return false;
    };
    query_status_notifier_host_with_conn(&conn)
}

#[cfg(not(target_os = "linux"))]
pub fn query_status_notifier_host_on_session_bus() -> bool {
    true
}

#[cfg(target_os = "linux")]
fn query_status_notifier_host_with_conn(conn: &zbus::blocking::Connection) -> bool {
    let has_owner: bool = match conn
        .call_method(
            Some("org.freedesktop.DBus"),
            "/org/freedesktop/DBus",
            Some("org.freedesktop.DBus"),
            "NameHasOwner",
            &("org.kde.StatusNotifierWatcher",),
        )
        .and_then(|msg| msg.body().deserialize())
    {
        Ok(v) => v,
        Err(_) => return false,
    };
    if !has_owner {
        return false;
    }

    let reply = match conn.call_method(
        Some("org.kde.StatusNotifierWatcher"),
        "/StatusNotifierWatcher",
        Some("org.freedesktop.DBus.Properties"),
        "Get",
        &(
            "org.kde.StatusNotifierWatcher",
            "IsStatusNotifierHostRegistered",
        ),
    ) {
        Ok(msg) => msg,
        Err(_) => return false,
    };

    match reply.body().deserialize::<zbus::zvariant::OwnedValue>() {
        Ok(val) => bool::try_from(val).unwrap_or(false),
        Err(_) => false,
    }
}

enum RefreshRequest {
    Async,
    Sync(mpsc::Sender<bool>),
}

#[cfg(target_os = "linux")]
fn spawn_dbus_host_listener(refresh_tx: mpsc::Sender<RefreshRequest>) {
    let _ = thread::Builder::new()
        .name("qspace-tray-host-dbus".into())
        .spawn(move || {
            let Ok(conn) = zbus::blocking::Connection::session() else {
                return;
            };

            // Subscribe to the connection's message stream BEFORE calling AddMatch
            // so no signal delivered between AddMatch and iterating can be dropped.
            let messages = zbus::blocking::MessageIterator::from(&conn);

            let rules = [
                "type='signal',sender='org.freedesktop.DBus',interface='org.freedesktop.DBus',member='NameOwnerChanged',arg0='org.kde.StatusNotifierWatcher'",
                "type='signal',interface='org.kde.StatusNotifierWatcher',member='StatusNotifierHostRegistered'",
                "type='signal',interface='org.kde.StatusNotifierWatcher',member='StatusNotifierHostUnregistered'",
            ];
            for rule in rules {
                if conn
                    .call_method(
                        Some("org.freedesktop.DBus"),
                        "/org/freedesktop/DBus",
                        Some("org.freedesktop.DBus"),
                        "AddMatch",
                        &(rule,),
                    )
                    .is_err()
                {
                    return;
                }
            }

            // Request one serialized refresh after AddMatch is active to close any
            // transition window before the match rules took effect.
            if refresh_tx.send(RefreshRequest::Async).is_err() {
                return;
            }

            for msg in messages {
                let Ok(msg) = msg else {
                    break;
                };
                if msg.message_type() != zbus::message::Type::Signal {
                    continue;
                }
                let header = msg.header();
                let is_relevant = matches!(
                    (
                        header.interface().map(|i| i.as_str()),
                        header.member().map(|m| m.as_str()),
                    ),
                    (Some("org.freedesktop.DBus"), Some("NameOwnerChanged"))
                        | (
                            Some("org.kde.StatusNotifierWatcher"),
                            Some("StatusNotifierHostRegistered" | "StatusNotifierHostUnregistered"),
                        )
                );
                if is_relevant && refresh_tx.send(RefreshRequest::Async).is_err() {
                    break;
                }
            }
        });
}

/// Cached, non-blocking view of whether a StatusNotifier host is currently present.
///
/// Main-thread reads (`is_tray_available`, `host_registered`) are lock-free atomic loads.
/// A single background worker (`qspace-tray-host-refresh`) owns every probe and every
/// write to `host_registered`; startup, window opens, the `--hidden` wait loop, and
/// D-Bus signal listeners all funnel refresh requests through it so concurrent or stale
/// probes can never overwrite a newer transition.
#[derive(Clone)]
pub struct TrayHostState {
    icon_built: bool,
    host_registered: Arc<AtomicBool>,
    refresh_tx: Option<mpsc::Sender<RefreshRequest>>,
}

impl TrayHostState {
    pub fn new_for_session(icon_built: bool) -> Self {
        let state = Self::new_with_probe(
            icon_built,
            query_status_notifier_host_on_session_bus,
            INITIAL_HOST_PROBE_BUDGET,
        );
        #[cfg(target_os = "linux")]
        if let Some(ref tx) = state.refresh_tx {
            spawn_dbus_host_listener(tx.clone());
        }
        state
    }

    pub fn new_with_probe<F>(icon_built: bool, probe: F, initial_budget: Duration) -> Self
    where
        F: Fn() -> bool + Send + 'static,
    {
        let host_registered = Arc::new(AtomicBool::new(false));
        if !icon_built {
            return Self {
                icon_built: false,
                host_registered,
                refresh_tx: None,
            };
        }

        let (refresh_tx, refresh_rx) = mpsc::channel::<RefreshRequest>();
        let (init_tx, init_rx) = mpsc::channel::<()>();
        let flag = Arc::clone(&host_registered);

        let spawned = thread::Builder::new()
            .name("qspace-tray-host-refresh".into())
            .spawn(move || {
                flag.store(probe(), Ordering::Release);
                let _ = init_tx.send(());

                while let Ok(first) = refresh_rx.recv() {
                    let mut waiters = Vec::new();
                    if let RefreshRequest::Sync(tx) = first {
                        waiters.push(tx);
                    }
                    // Coalesce requests queued before this probe starts. Requests
                    // arriving while `probe()` runs remain queued and trigger
                    // exactly one follow-up probe on the next iteration.
                    while let Ok(req) = refresh_rx.try_recv() {
                        if let RefreshRequest::Sync(tx) = req {
                            waiters.push(tx);
                        }
                    }

                    let present = probe();
                    flag.store(present, Ordering::Release);
                    for tx in waiters {
                        let _ = tx.send(present);
                    }
                }
            });

        if spawned.is_ok() {
            let _ = init_rx.recv_timeout(initial_budget);
        }

        Self {
            icon_built: true,
            host_registered,
            refresh_tx: Some(refresh_tx),
        }
    }

    pub fn icon_built(&self) -> bool {
        self.icon_built
    }

    pub fn host_registered(&self) -> bool {
        self.host_registered.load(Ordering::Acquire)
    }

    pub fn is_tray_available(&self) -> bool {
        is_tray_available(self.icon_built, self.host_registered())
    }

    /// Triggers an asynchronous probe on the serialized refresh worker without
    /// blocking the caller.
    pub fn refresh_async(&self) {
        if let Some(ref tx) = self.refresh_tx {
            let _ = tx.send(RefreshRequest::Async);
        }
    }

    /// Requests a serialized probe on the refresh worker and blocks until a probe
    /// started after this call completes, returning the freshly stored answer.
    /// Must only be called from a background thread (never the main UI thread).
    pub fn refresh_blocking(&self) -> bool {
        let Some(ref tx) = self.refresh_tx else {
            return false;
        };
        let (reply_tx, reply_rx) = mpsc::channel();
        if tx.send(RefreshRequest::Sync(reply_tx)).is_err() {
            return self.host_registered();
        }
        reply_rx.recv().unwrap_or_else(|_| self.host_registered())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicUsize;
    use std::time::Instant;

    #[test]
    fn is_tray_available_requires_both_icon_and_host() {
        assert!(!is_tray_available(false, false));
        assert!(!is_tray_available(false, true));
        assert!(!is_tray_available(true, false));
        assert!(is_tray_available(true, true));
    }

    #[test]
    fn plan_startup_window_handles_hidden_icon_and_host_combinations() {
        assert_eq!(
            plan_startup_window(false, true, true),
            StartupWindowPlan::OpenNow
        );
        assert_eq!(
            plan_startup_window(false, true, false),
            StartupWindowPlan::OpenNow
        );
        assert_eq!(
            plan_startup_window(false, false, false),
            StartupWindowPlan::OpenNow
        );
        assert_eq!(
            plan_startup_window(true, false, false),
            StartupWindowPlan::OpenNow
        );
        assert_eq!(
            plan_startup_window(true, false, true),
            StartupWindowPlan::OpenNow
        );
        assert_eq!(
            plan_startup_window(true, true, true),
            StartupWindowPlan::StayHidden
        );
        assert_eq!(
            plan_startup_window(true, true, false),
            StartupWindowPlan::WaitForHostThenFallback
        );
    }

    #[test]
    fn wait_for_tray_host_succeeds_immediately_or_after_delay_or_times_out() {
        // Immediate host -> 0 sleeps
        let mut sleeps = Vec::new();
        assert!(wait_for_tray_host(
            TRAY_HOST_WAIT_TIMEOUT,
            TRAY_HOST_WAIT_INTERVAL,
            || true,
            |d| sleeps.push(d),
        ));
        assert!(sleeps.is_empty());

        // Host appears on 4th probe (after 3 s)
        let mut calls = 0usize;
        let mut sleeps = Vec::new();
        assert!(wait_for_tray_host(
            TRAY_HOST_WAIT_TIMEOUT,
            TRAY_HOST_WAIT_INTERVAL,
            || {
                calls += 1;
                calls >= 4
            },
            |d| sleeps.push(d),
        ));
        assert_eq!(sleeps, vec![Duration::from_secs(1); 3]);

        // Host never appears -> sleeps total 30 s then returns false
        let mut sleeps = Vec::new();
        assert!(!wait_for_tray_host(
            TRAY_HOST_WAIT_TIMEOUT,
            TRAY_HOST_WAIT_INTERVAL,
            || false,
            |d| sleeps.push(d),
        ));
        let total: Duration = sleeps.iter().copied().sum();
        assert_eq!(total, Duration::from_secs(30));
        assert_eq!(sleeps.len(), 30);
    }

    #[test]
    fn tray_host_state_caches_and_refreshes_off_main_thread() {
        let present = Arc::new(AtomicBool::new(false));
        let present_probe = Arc::clone(&present);
        let probe_calls = Arc::new(AtomicUsize::new(0));
        let probe_calls_bg = Arc::clone(&probe_calls);

        let state = TrayHostState::new_with_probe(
            true,
            move || {
                probe_calls_bg.fetch_add(1, Ordering::SeqCst);
                present_probe.load(Ordering::Acquire)
            },
            Duration::from_millis(200),
        );
        assert!(state.icon_built());
        assert!(!state.is_tray_available());
        assert_eq!(probe_calls.load(Ordering::SeqCst), 1);

        // Panel comes up; refresh_async updates the atomic in background.
        present.store(true, Ordering::Release);
        state.refresh_async();
        let deadline = Instant::now() + Duration::from_secs(1);
        while Instant::now() < deadline && !state.is_tray_available() {
            thread::sleep(Duration::from_millis(5));
        }
        assert!(state.is_tray_available());

        // Panel disappears; refresh_async updates back to false.
        present.store(false, Ordering::Release);
        state.refresh_async();
        let deadline = Instant::now() + Duration::from_secs(1);
        while Instant::now() < deadline && state.is_tray_available() {
            thread::sleep(Duration::from_millis(5));
        }
        assert!(!state.is_tray_available());
    }

    #[test]
    fn tray_host_state_does_not_block_past_initial_budget_on_slow_probe() {
        let start = Instant::now();
        let state = TrayHostState::new_with_probe(
            true,
            || {
                thread::sleep(Duration::from_millis(300));
                true
            },
            Duration::from_millis(30),
        );
        assert!(
            start.elapsed() < Duration::from_millis(150),
            "constructor blocked for {:?}",
            start.elapsed()
        );
        // Initially defaults to false when budget expires, then flips true when probe completes.
        assert!(!state.is_tray_available());
        let deadline = Instant::now() + Duration::from_secs(1);
        while Instant::now() < deadline && !state.is_tray_available() {
            thread::sleep(Duration::from_millis(10));
        }
        assert!(state.is_tray_available());
    }

    #[test]
    fn tray_host_state_when_icon_not_built_never_probes() {
        let calls = Arc::new(AtomicUsize::new(0));
        let calls_bg = Arc::clone(&calls);
        let state = TrayHostState::new_with_probe(
            false,
            move || {
                calls_bg.fetch_add(1, Ordering::SeqCst);
                true
            },
            Duration::from_millis(50),
        );
        assert!(!state.icon_built());
        assert!(!state.is_tray_available());
        state.refresh_async();
        assert!(!state.refresh_blocking());
        assert_eq!(calls.load(Ordering::SeqCst), 0);
    }

    #[test]
    fn refresh_during_in_flight_probe_runs_exactly_one_followup_and_never_overwrites_stale() {
        let (entered_tx, entered_rx) = mpsc::channel::<()>();
        let (release_tx, release_rx) = mpsc::channel::<()>();
        let release_rx = Arc::new(std::sync::Mutex::new(release_rx));
        let present = Arc::new(AtomicBool::new(false));
        let present_probe = Arc::clone(&present);
        let calls = Arc::new(AtomicUsize::new(0));
        let calls_probe = Arc::clone(&calls);
        let active_probes = Arc::new(AtomicUsize::new(0));
        let active_probes_bg = Arc::clone(&active_probes);
        let max_concurrent = Arc::new(AtomicUsize::new(0));
        let max_concurrent_bg = Arc::clone(&max_concurrent);

        let state = TrayHostState::new_with_probe(
            true,
            move || {
                let concurrent = active_probes_bg.fetch_add(1, Ordering::SeqCst) + 1;
                max_concurrent_bg.fetch_max(concurrent, Ordering::SeqCst);
                let n = calls_probe.fetch_add(1, Ordering::SeqCst);
                let answer = if n == 0 {
                    let _ = entered_tx.send(());
                    let _ = release_rx
                        .lock()
                        .unwrap()
                        .recv_timeout(Duration::from_secs(2));
                    // Stale pre-transition snapshot captured before panel started.
                    false
                } else {
                    present_probe.load(Ordering::Acquire)
                };
                active_probes_bg.fetch_sub(1, Ordering::SeqCst);
                answer
            },
            Duration::from_millis(20),
        );

        // Wait until probe #1 is blocked in-flight.
        entered_rx.recv_timeout(Duration::from_secs(1)).unwrap();

        // Panel starts while probe #1 is still running; multiple async refreshes
        // (signal + window open) and a blocking wait-loop refresh all arrive in flight.
        present.store(true, Ordering::Release);
        state.refresh_async();
        state.refresh_async();
        let state_waiter = state.clone();
        let waiter = thread::spawn(move || state_waiter.refresh_blocking());

        // Give the waiter thread a brief moment to enqueue its request before releasing probe #1.
        thread::sleep(Duration::from_millis(20));
        assert_eq!(calls.load(Ordering::SeqCst), 1);

        // Release stale probe #1 -> worker must run exactly one follow-up probe (#2)
        // that observes `true`, updates `host_registered`, and wakes the waiter with `true`.
        let _ = release_tx.send(());

        assert!(
            waiter.join().unwrap(),
            "blocking refresh must return the fresh post-transition answer"
        );
        assert!(
            state.is_tray_available(),
            "stale in-flight probe must not overwrite host_registered with false"
        );
        // Give worker a moment to make sure no extra probe runs.
        thread::sleep(Duration::from_millis(30));
        assert_eq!(
            calls.load(Ordering::SeqCst),
            2,
            "all refreshes queued during probe #1 must coalesce into exactly one follow-up probe"
        );
        assert_eq!(
            max_concurrent.load(Ordering::SeqCst),
            1,
            "probes must be strictly serialized"
        );

        // Verify reverse transition (panel stops -> blocking refresh observes false).
        present.store(false, Ordering::Release);
        assert!(!state.refresh_blocking());
        assert!(!state.is_tray_available());
        assert_eq!(calls.load(Ordering::SeqCst), 3);
    }
}
