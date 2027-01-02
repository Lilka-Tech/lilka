//! Passive macOS mouse kill-switch (`kCGEventTapOptionListenOnly`) for Handoff.
//! Strictly read-only observation — never modifies or suppresses OS mouse events,
//! preserving drag operations across displays and Spaces.

use serde::Serialize;
use std::collections::HashSet;
use std::time::{Duration, Instant};

pub const MOUSE_MOVE_WINDOW: Duration = Duration::from_millis(120);
pub const IDLE_DISPLACEMENT_PX: f64 = 24.0;
pub const ACTUATION_YANK_PX: f64 = 80.0;
pub const JITTER_FLOOR_PX: f64 = 8.0;
pub const INTERRUPT_COOLDOWN: Duration = Duration::from_millis(150);

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum MouseInputKind {
    Move,
    LeftDown,
    RightDown,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HumanInterruptEvent {
    pub action: String,
    pub reason: String,
    pub source_pid: i32,
    pub x: f64,
    pub y: f64,
    pub displacement_px: f64,
    pub timestamp_ms: u64,
}

/// Pure, clock-injectable human mouse interrupt detector.
#[derive(Default)]
pub struct HumanInterruptDetector {
    ignored_pids: HashSet<i32>,
    actuation_window_active: bool,
    anchor: Option<(f64, f64, Instant)>,
    last_interrupt_at: Option<Instant>,
}

impl HumanInterruptDetector {
    pub fn new(ignored_pids: impl IntoIterator<Item = i32>) -> Self {
        let filtered: HashSet<i32> = ignored_pids.into_iter().filter(|&pid| pid > 0).collect();
        Self {
            ignored_pids: filtered,
            actuation_window_active: false,
            anchor: None,
            last_interrupt_at: None,
        }
    }

    pub fn update_ignored_pids(&mut self, ignored_pids: impl IntoIterator<Item = i32>) {
        self.ignored_pids = ignored_pids.into_iter().filter(|&pid| pid > 0).collect();
    }

    pub fn set_actuation_window(&mut self, active: bool) {
        if self.actuation_window_active != active {
            self.actuation_window_active = active;
            // Reset anchor across synthetic actuation boundaries so MCP cursor teleports
            // never cause false displacement spikes on the next physical jitter event.
            self.anchor = None;
        }
    }

    pub fn on_mouse_event(
        &mut self,
        kind: MouseInputKind,
        x: f64,
        y: f64,
        source_pid: i32,
        now: Instant,
        now_epoch_ms: u64,
    ) -> Option<HumanInterruptEvent> {
        if source_pid > 0 && self.ignored_pids.contains(&source_pid) {
            // Synthetic cursor move/click from MCP or Lilka itself: ignore and clear anchor.
            self.anchor = None;
            return None;
        }

        match kind {
            MouseInputKind::LeftDown | MouseInputKind::RightDown => {
                self.anchor = Some((x, y, now));
                self.last_interrupt_at = Some(now);
                let reason = if kind == MouseInputKind::LeftDown {
                    "left_mouse_down"
                } else {
                    "right_mouse_down"
                };
                Some(HumanInterruptEvent {
                    action: "human_mouse_interrupt".to_string(),
                    reason: reason.to_string(),
                    source_pid,
                    x,
                    y,
                    displacement_px: 0.0,
                    timestamp_ms: now_epoch_ms,
                })
            }
            MouseInputKind::Move => {
                let Some((ax, ay, at)) = self.anchor else {
                    self.anchor = Some((x, y, now));
                    return None;
                };
                if now.saturating_duration_since(at) > MOUSE_MOVE_WINDOW {
                    self.anchor = Some((x, y, now));
                    return None;
                }

                let dist = (x - ax).hypot(y - ay);
                if dist < JITTER_FLOOR_PX {
                    return None;
                }

                let threshold = if self.actuation_window_active {
                    ACTUATION_YANK_PX
                } else {
                    IDLE_DISPLACEMENT_PX
                };

                if dist < threshold {
                    return None;
                }

                self.anchor = Some((x, y, now));
                if let Some(prev) = self.last_interrupt_at {
                    if now.saturating_duration_since(prev) < INTERRUPT_COOLDOWN {
                        return None;
                    }
                }
                self.last_interrupt_at = Some(now);

                Some(HumanInterruptEvent {
                    action: "human_mouse_interrupt".to_string(),
                    reason: if self.actuation_window_active {
                        "mouse_yank".to_string()
                    } else {
                        "mouse_move".to_string()
                    },
                    source_pid,
                    x,
                    y,
                    displacement_px: dist,
                    timestamp_ms: now_epoch_ms,
                })
            }
        }
    }
}

#[cfg(target_os = "macos")]
mod macos_mouse_tap {
    use super::*;
    use std::ffi::c_void;
    use std::ptr;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::mpsc::{self, Receiver, Sender};
    use std::sync::{Arc, Mutex, OnceLock};
    use std::thread;

    type CGEventTapProxy = *mut c_void;
    type CGEventRef = *mut c_void;
    type CFMachPortRef = *mut c_void;
    type CFRunLoopSourceRef = *mut c_void;
    type CFRunLoopRef = *mut c_void;

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct CGPoint {
        x: f64,
        y: f64,
    }

    const K_CG_SESSION_EVENT_TAP: u32 = 1;
    const K_CG_HEAD_INSERT_EVENT_TAP: u32 = 0;
    const K_CG_EVENT_TAP_OPTION_LISTEN_ONLY: u32 = 1;

    const K_CG_EVENT_LEFT_MOUSE_DOWN: u32 = 1;
    const K_CG_EVENT_RIGHT_MOUSE_DOWN: u32 = 3;
    const K_CG_EVENT_MOUSE_MOVED: u32 = 5;
    const K_CG_EVENT_TAP_DISABLED_BY_TIMEOUT: u32 = 0xFFFF_FFFE;
    const K_CG_EVENT_TAP_DISABLED_BY_USER_INPUT: u32 = 0xFFFF_FFFF;

    // CGEventField::kCGEventSourceUnixProcessID = 41
    const K_CG_EVENT_SOURCE_UNIX_PROCESS_ID: u32 = 41;

    type EventTapCallback = unsafe extern "C" fn(
        proxy: CGEventTapProxy,
        event_type: u32,
        event: CGEventRef,
        user_info: *mut c_void,
    ) -> CGEventRef;

    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGEventTapCreate(
            tap: u32,
            place: u32,
            options: u32,
            events_of_interest: u64,
            callback: EventTapCallback,
            user_info: *mut c_void,
        ) -> CFMachPortRef;
        fn CGEventTapEnable(tap: CFMachPortRef, enable: bool);
        fn CGEventGetIntegerValueField(event: CGEventRef, field: u32) -> i64;
        fn CGEventGetLocation(event: CGEventRef) -> CGPoint;
    }

    #[link(name = "CoreFoundation", kind = "framework")]
    extern "C" {
        fn CFMachPortCreateRunLoopSource(
            allocator: *const c_void,
            port: CFMachPortRef,
            order: isize,
        ) -> CFRunLoopSourceRef;
        fn CFMachPortInvalidate(port: CFMachPortRef);
        fn CFRunLoopGetCurrent() -> CFRunLoopRef;
        fn CFRunLoopAddSource(rl: CFRunLoopRef, source: CFRunLoopSourceRef, mode: *const c_void);
        fn CFRunLoopRemoveSource(rl: CFRunLoopRef, source: CFRunLoopSourceRef, mode: *const c_void);
        fn CFRunLoopRunInMode(mode: *const c_void, seconds: f64, return_after_source: bool) -> i32;
        fn CFRelease(cf: *const c_void);
        static kCFRunLoopCommonModes: *const c_void;
        static kCFRunLoopDefaultMode: *const c_void;
    }

    struct MouseTapContext {
        detector: Arc<Mutex<HumanInterruptDetector>>,
        tx: Sender<HumanInterruptEvent>,
        tap_port: CFMachPortRef,
    }

    fn now_epoch_ms() -> u64 {
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0)
    }

    unsafe extern "C" fn callback(
        _proxy: CGEventTapProxy,
        event_type: u32,
        event: CGEventRef,
        user_info: *mut c_void,
    ) -> CGEventRef {
        if user_info.is_null() {
            return event;
        }
        let ctx = &*(user_info as *const MouseTapContext);
        if event_type == K_CG_EVENT_TAP_DISABLED_BY_TIMEOUT
            || event_type == K_CG_EVENT_TAP_DISABLED_BY_USER_INPUT
        {
            if !ctx.tap_port.is_null() {
                CGEventTapEnable(ctx.tap_port, true);
            }
            return event;
        }

        let kind = match event_type {
            K_CG_EVENT_MOUSE_MOVED => MouseInputKind::Move,
            K_CG_EVENT_LEFT_MOUSE_DOWN => MouseInputKind::LeftDown,
            K_CG_EVENT_RIGHT_MOUSE_DOWN => MouseInputKind::RightDown,
            _ => return event,
        };

        let source_pid = CGEventGetIntegerValueField(event, K_CG_EVENT_SOURCE_UNIX_PROCESS_ID) as i32;
        let loc = CGEventGetLocation(event);

        if let Ok(mut det) = ctx.detector.lock() {
            if let Some(ev) = det.on_mouse_event(
                kind,
                loc.x,
                loc.y,
                source_pid,
                Instant::now(),
                now_epoch_ms(),
            ) {
                let _ = ctx.tx.send(ev);
            }
        }
        // Strictly listen-only tap: always pass the event untouched.
        event
    }

    struct MouseTapRuntime {
        stop: Arc<AtomicBool>,
        detector: Arc<Mutex<HumanInterruptDetector>>,
        rx: Mutex<Receiver<HumanInterruptEvent>>,
    }

    static RUNTIME: OnceLock<Mutex<Option<MouseTapRuntime>>> = OnceLock::new();

    fn runtime_slot() -> &'static Mutex<Option<MouseTapRuntime>> {
        RUNTIME.get_or_init(|| Mutex::new(None))
    }

    pub fn start(ignored_pids: Vec<i32>) -> Result<(), String> {
        stop();
        let stop_flag = Arc::new(AtomicBool::new(false));
        let stop_worker = Arc::clone(&stop_flag);
        let detector = Arc::new(Mutex::new(HumanInterruptDetector::new(ignored_pids)));
        let detector_worker = Arc::clone(&detector);
        let (tx, rx) = mpsc::channel();
        let (ready_tx, ready_rx) = mpsc::sync_channel::<Result<(), String>>(1);

        thread::Builder::new()
            .name("lilka-human-interrupt".into())
            .spawn(move || {
                let mut ctx = Box::new(MouseTapContext {
                    detector: Arc::clone(&detector_worker),
                    tx,
                    tap_port: ptr::null_mut(),
                });
                let mask = (1u64 << K_CG_EVENT_LEFT_MOUSE_DOWN)
                    | (1u64 << K_CG_EVENT_RIGHT_MOUSE_DOWN)
                    | (1u64 << K_CG_EVENT_MOUSE_MOVED);

                let tap = unsafe {
                    CGEventTapCreate(
                        K_CG_SESSION_EVENT_TAP,
                        K_CG_HEAD_INSERT_EVENT_TAP,
                        K_CG_EVENT_TAP_OPTION_LISTEN_ONLY,
                        mask,
                        callback,
                        (&mut *ctx as *mut MouseTapContext).cast(),
                    )
                };
                if tap.is_null() {
                    let _ = ready_tx.send(Err(
                        "Could not create passive macOS mouse event tap; grant Accessibility/Input Monitoring permission."
                            .to_string(),
                    ));
                    return;
                }
                ctx.tap_port = tap;

                let source = unsafe { CFMachPortCreateRunLoopSource(ptr::null(), tap, 0) };
                if source.is_null() {
                    unsafe {
                        CFMachPortInvalidate(tap);
                        CFRelease(tap.cast_const());
                    }
                    let _ = ready_tx.send(Err("Failed creating CFRunLoopSource for mouse tap".to_string()));
                    return;
                }

                let rl = unsafe { CFRunLoopGetCurrent() };
                unsafe {
                    CFRunLoopAddSource(rl, source, kCFRunLoopCommonModes);
                    CGEventTapEnable(tap, true);
                }
                let _ = ready_tx.send(Ok(()));

                while !stop_worker.load(Ordering::Acquire) {
                    unsafe {
                        CFRunLoopRunInMode(kCFRunLoopDefaultMode, 0.04, false);
                    }
                }

                unsafe {
                    CGEventTapEnable(tap, false);
                    CFRunLoopRemoveSource(rl, source, kCFRunLoopCommonModes);
                    CFRelease(source.cast_const());
                    CFMachPortInvalidate(tap);
                    CFRelease(tap.cast_const());
                }
            })
            .map_err(|e| format!("Failed spawning human interrupt watch thread: {e}"))?;

        ready_rx
            .recv_timeout(Duration::from_secs(3))
            .map_err(|_| "Timed out starting passive mouse watch".to_string())??;

        if let Ok(mut slot) = runtime_slot().lock() {
            *slot = Some(MouseTapRuntime {
                stop: stop_flag,
                detector,
                rx: Mutex::new(rx),
            });
        }
        Ok(())
    }

    pub fn update_ignored_pids(ignored_pids: Vec<i32>) {
        if let Ok(slot) = runtime_slot().lock() {
            if let Some(rt) = slot.as_ref() {
                if let Ok(mut det) = rt.detector.lock() {
                    det.update_ignored_pids(ignored_pids);
                }
            }
        }
    }

    pub fn set_actuation_window(active: bool) {
        if let Ok(slot) = runtime_slot().lock() {
            if let Some(rt) = slot.as_ref() {
                if let Ok(mut det) = rt.detector.lock() {
                    det.set_actuation_window(active);
                }
            }
        }
    }

    pub fn drain_events() -> Vec<HumanInterruptEvent> {
        let mut events = Vec::new();
        if let Ok(slot) = runtime_slot().lock() {
            if let Some(rt) = slot.as_ref() {
                if let Ok(rx) = rt.rx.lock() {
                    while let Ok(ev) = rx.try_recv() {
                        events.push(ev);
                    }
                }
            }
        }
        events
    }

    pub fn stop() {
        if let Ok(mut slot) = runtime_slot().lock() {
            if let Some(rt) = slot.take() {
                rt.stop.store(true, Ordering::Release);
            }
        }
    }
}

pub fn start_human_interrupt_watch(ignored_pids: Vec<i32>) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        macos_mouse_tap::start(ignored_pids)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = ignored_pids;
        Err("Passive mouse interrupt watch is only supported on macOS.".to_string())
    }
}

pub fn update_human_interrupt_ignored_pids(ignored_pids: Vec<i32>) {
    #[cfg(target_os = "macos")]
    macos_mouse_tap::update_ignored_pids(ignored_pids);
    #[cfg(not(target_os = "macos"))]
    let _ = ignored_pids;
}

pub fn set_human_interrupt_actuation_window(active: bool) {
    #[cfg(target_os = "macos")]
    macos_mouse_tap::set_actuation_window(active);
    #[cfg(not(target_os = "macos"))]
    let _ = active;
}

pub fn drain_human_interrupts() -> Vec<HumanInterruptEvent> {
    #[cfg(target_os = "macos")]
    {
        macos_mouse_tap::drain_events()
    }
    #[cfg(not(target_os = "macos"))]
    {
        Vec::new()
    }
}

pub fn stop_human_interrupt_watch() {
    #[cfg(target_os = "macos")]
    macos_mouse_tap::stop();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ignored_mcp_pid_produces_no_interrupt() {
        let mut det = HumanInterruptDetector::new([4242]);
        let t0 = Instant::now();
        assert_eq!(
            det.on_mouse_event(MouseInputKind::Move, 100.0, 100.0, 4242, t0, 1000),
            None
        );
        assert_eq!(
            det.on_mouse_event(
                MouseInputKind::Move,
                500.0,
                500.0,
                4242,
                t0 + Duration::from_millis(20),
                1020,
            ),
            None
        );
        assert_eq!(
            det.on_mouse_event(
                MouseInputKind::LeftDown,
                500.0,
                500.0,
                4242,
                t0 + Duration::from_millis(30),
                1030,
            ),
            None
        );
    }

    #[test]
    fn human_click_triggers_interrupt_immediately() {
        let mut det = HumanInterruptDetector::new([4242]);
        let t0 = Instant::now();
        let ev = det
            .on_mouse_event(MouseInputKind::LeftDown, 320.0, 240.0, 0, t0, 2000)
            .expect("human left click should interrupt");
        assert_eq!(ev.action, "human_mouse_interrupt");
        assert_eq!(ev.reason, "left_mouse_down");
        assert_eq!(ev.source_pid, 0);

        let ev_r = det
            .on_mouse_event(
                MouseInputKind::RightDown,
                320.0,
                240.0,
                999,
                t0 + Duration::from_millis(10),
                2010,
            )
            .expect("human right click should interrupt");
        assert_eq!(ev_r.reason, "right_mouse_down");
    }

    #[test]
    fn human_movement_over_24px_triggers_interrupt_while_tiny_jitter_is_ignored() {
        let mut det = HumanInterruptDetector::new([4242]);
        let t0 = Instant::now();
        // Anchor set at (100, 100)
        assert!(det
            .on_mouse_event(MouseInputKind::Move, 100.0, 100.0, 0, t0, 3000)
            .is_none());
        // Tiny sensor jitter (< 8px) ignored
        assert!(det
            .on_mouse_event(
                MouseInputKind::Move,
                104.0,
                103.0,
                0,
                t0 + Duration::from_millis(25),
                3025,
            )
            .is_none());
        assert!(det
            .on_mouse_event(
                MouseInputKind::Move,
                101.0,
                98.0,
                0,
                t0 + Duration::from_millis(40),
                3040,
            )
            .is_none());
        // Intentional movement > 24px within 120ms triggers interrupt
        let ev = det
            .on_mouse_event(
                MouseInputKind::Move,
                130.0,
                100.0,
                0,
                t0 + Duration::from_millis(60),
                3060,
            )
            .expect("movement > 24px within 120ms should interrupt");
        assert_eq!(ev.action, "human_mouse_interrupt");
        assert_eq!(ev.reason, "mouse_move");
        assert!(ev.displacement_px >= 24.0);
    }

    #[test]
    fn actuation_window_suppresses_small_motion_but_allows_large_human_yank() {
        let mut det = HumanInterruptDetector::new([4242]);
        det.set_actuation_window(true);
        let t0 = Instant::now();
        assert!(det
            .on_mouse_event(MouseInputKind::Move, 200.0, 200.0, 0, t0, 4000)
            .is_none());
        // 40px motion during actuation window is suppressed (< 80px yank threshold)
        assert!(det
            .on_mouse_event(
                MouseInputKind::Move,
                240.0,
                200.0,
                0,
                t0 + Duration::from_millis(40),
                4040,
            )
            .is_none());
        // 95px intentional yank overrides actuation window immediately
        let ev = det
            .on_mouse_event(
                MouseInputKind::Move,
                295.0,
                200.0,
                0,
                t0 + Duration::from_millis(70),
                4070,
            )
            .expect("large human yank (>= 80px) must interrupt during actuation window");
        assert_eq!(ev.action, "human_mouse_interrupt");
        assert_eq!(ev.reason, "mouse_yank");
        assert!(ev.displacement_px >= 80.0);
    }
}
