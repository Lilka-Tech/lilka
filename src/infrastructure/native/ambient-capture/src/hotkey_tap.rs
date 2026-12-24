//! Global keyboard shortcut state machine and macOS CGEventTap engine.
//! Adapted from anomalyco/hex `src/suppression/tap.rs` and `src/capture_host/drawing.rs`
//! (MIT License, Copyright (c) 2026 Christopher Langton).

use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

pub const DICTATION_HOLD_THRESHOLD: Duration = Duration::from_millis(280);
pub const ANNOTATE_DRAW_HOLD_THRESHOLD: Duration = Duration::from_millis(250);
pub const HANDOFF_PTT_HOLD_THRESHOLD: Duration = Duration::from_millis(250);
pub const HANDOFF_DOUBLE_ESC_WINDOW: Duration = Duration::from_millis(700);

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HotkeyBinding {
    pub key_code: u16,
    #[serde(default)]
    pub command: bool,
    #[serde(default)]
    pub option: bool,
    #[serde(default)]
    pub control: bool,
    #[serde(default)]
    pub shift: bool,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HotkeyConfig {
    pub dictation: Option<HotkeyBinding>,
    #[serde(default = "default_dictation_mode")]
    pub dictation_mode: String, // "hold" | "toggle"
    pub raw_dictation: Option<HotkeyBinding>,
    pub annotate: Option<HotkeyBinding>,
    pub meeting_toggle: Option<HotkeyBinding>,
    pub paste_last: Option<HotkeyBinding>,
    #[serde(default)]
    pub handoff: Option<HotkeyBinding>,
}

fn default_dictation_mode() -> String {
    "hold".to_string()
}

impl Default for HotkeyConfig {
    fn default() -> Self {
        Self {
            // Default: Option+Space (key 0x31) for dictation, Option+Shift+A (0x00) for annotate,
            // Option+Shift+V (0x09) for paste_last, Option+Shift+M (0x2E) for meeting toggle.
            dictation: Some(HotkeyBinding {
                key_code: 0x31,
                command: false,
                option: true,
                control: false,
                shift: false,
            }),
            dictation_mode: "hold".to_string(),
            raw_dictation: None,
            annotate: Some(HotkeyBinding {
                key_code: 0x00,
                command: false,
                option: true,
                control: false,
                shift: true,
            }),
            meeting_toggle: Some(HotkeyBinding {
                key_code: 0x2E,
                command: false,
                option: true,
                control: false,
                shift: true,
            }),
            paste_last: Some(HotkeyBinding {
                key_code: 0x09,
                command: false,
                option: true,
                control: false,
                shift: true,
            }),
            handoff: Some(HotkeyBinding {
                key_code: 0x31,
                command: false,
                option: false,
                control: true,
                shift: false,
            }),
        }
    }
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HotkeyEvent {
    pub action: String,
    pub timestamp_ms: u64,
}

#[derive(Clone, Copy, Debug, Default)]
pub struct ModifierState {
    pub command: bool,
    pub option: bool,
    pub control: bool,
    pub shift: bool,
}

impl HotkeyBinding {
    pub fn matches(&self, key_code: u16, mods: ModifierState) -> bool {
        self.key_code == key_code
            && self.command == mods.command
            && self.option == mods.option
            && self.control == mods.control
            && self.shift == mods.shift
    }
}

/// Pure, clock-injectable state machine for Hold-to-Talk, Tap-to-Toggle, and Hold-to-Draw.
#[derive(Default)]
pub struct HotkeyStateMachine {
    pub config: HotkeyConfig,
    dictation_down_at: Option<Instant>,
    dictation_active: bool,
    dictation_raw: bool,
    annotate_recording: bool,
    annotate_down_at: Option<Instant>,
    annotate_drawing: bool,
    handoff_active: bool,
    handoff_down_at: Option<Instant>,
    handoff_ptt_active: bool,
    last_handoff_esc_at: Option<Instant>,
}

impl HotkeyStateMachine {
    pub fn new(config: HotkeyConfig) -> Self {
        Self {
            config,
            ..Default::default()
        }
    }

    pub fn set_annotate_recording(&mut self, active: bool) {
        self.annotate_recording = active;
        if !active {
            self.annotate_down_at = None;
            self.annotate_drawing = false;
        }
    }

    pub fn set_annotate_drawing(&mut self, active: bool) {
        self.annotate_drawing = active;
        if !active {
            self.annotate_down_at = None;
        }
    }

    pub fn set_dictation_active(&mut self, active: bool) {
        self.dictation_active = active;
        if !active {
            self.dictation_down_at = None;
            self.dictation_raw = false;
        }
    }

    pub fn set_handoff_active(&mut self, active: bool) {
        self.handoff_active = active;
        self.handoff_down_at = None;
        self.handoff_ptt_active = false;
        self.last_handoff_esc_at = None;
    }

    pub fn on_key_event(
        &mut self,
        key_code: u16,
        down: bool,
        mods: ModifierState,
        now: Instant,
    ) -> Option<(&'static str, bool)> {
        // Escape (0x35):
        // 1. Cancels active dictation.
        // 2. Exits drawing mode if currently drawing (both hold-to-draw and UI pencil toggle).
        // 3. Cancels the active annotated screen capture if recording without drawing.
        if down && key_code == 0x35 {
            if self.dictation_active || self.dictation_down_at.is_some() {
                self.dictation_active = false;
                self.dictation_down_at = None;
                return Some(("cancel", true));
            }
            if self.annotate_drawing {
                self.annotate_drawing = false;
                self.annotate_down_at = None;
                return Some(("annotate_draw_end", true));
            }
            if self.annotate_recording {
                self.annotate_recording = false;
                self.annotate_down_at = None;
                return Some(("annotate_cancel", true));
            }
            if self.handoff_active {
                if self.handoff_ptt_active {
                    self.handoff_ptt_active = false;
                    self.handoff_down_at = None;
                    self.last_handoff_esc_at = None;
                    return Some(("handoff_interrupt_turn", true));
                }
                if let Some(prev) = self.last_handoff_esc_at {
                    if now.saturating_duration_since(prev) <= HANDOFF_DOUBLE_ESC_WINDOW {
                        self.handoff_active = false;
                        self.handoff_down_at = None;
                        self.handoff_ptt_active = false;
                        self.last_handoff_esc_at = None;
                        return Some(("handoff_stop", true));
                    }
                }
                self.last_handoff_esc_at = Some(now);
                return Some(("handoff_interrupt_turn", true));
            }
        }

        if let Some(binding) = &self.config.paste_last {
            if down && binding.matches(key_code, mods) {
                return Some(("paste_last", true));
            }
        }

        if let Some(binding) = &self.config.meeting_toggle {
            if down && binding.matches(key_code, mods) {
                return Some(("meeting_toggle", true));
            }
        }

        // Annotate: tap starts/stops recording; hold >= 250ms while recording draws live.
        if let Some(binding) = self.config.annotate.clone() {
            if binding.key_code == key_code {
                if down && binding.matches(key_code, mods) {
                    if !self.annotate_recording {
                        self.annotate_recording = true;
                        self.annotate_down_at = None;
                        return Some(("annotate_start", true));
                    }
                    if self.annotate_down_at.is_none() {
                        self.annotate_down_at = Some(now);
                    }
                    return Some(("annotate_key_down", true));
                } else if !down && self.annotate_down_at.is_some() {
                    let started = self.annotate_down_at.take().unwrap();
                    if self.annotate_drawing
                        || now.saturating_duration_since(started) >= ANNOTATE_DRAW_HOLD_THRESHOLD
                    {
                        self.annotate_drawing = false;
                        return Some(("annotate_draw_end", true));
                    }
                    self.annotate_recording = false;
                    return Some(("annotate_stop", true));
                }
            }
        }

        // Handoff: when inactive, press activates; when active, short tap (<250ms) deactivates
        // and hold (>=250ms) enters Push-to-Talk (`handoff_ptt_start` / `handoff_ptt_stop`).
        if let Some(binding) = self.config.handoff.clone() {
            if binding.key_code == key_code {
                if down && binding.matches(key_code, mods) {
                    self.last_handoff_esc_at = None;
                    if !self.handoff_active {
                        self.handoff_active = true;
                        self.handoff_down_at = None;
                        self.handoff_ptt_active = false;
                        return Some(("handoff_toggle", true));
                    }
                    if self.handoff_down_at.is_none() {
                        self.handoff_down_at = Some(now);
                    }
                    return Some(("noop", true));
                } else if !down && self.handoff_down_at.is_some() {
                    let started = self.handoff_down_at.take().unwrap();
                    if self.handoff_ptt_active
                        || now.saturating_duration_since(started) >= HANDOFF_PTT_HOLD_THRESHOLD
                    {
                        self.handoff_ptt_active = false;
                        return Some(("handoff_ptt_stop", true));
                    }
                    self.handoff_active = false;
                    self.handoff_ptt_active = false;
                    self.last_handoff_esc_at = None;
                    return Some(("handoff_toggle", true));
                }
            }
        }

        // Dictation (normal or raw)
        let matched_raw = self
            .config
            .raw_dictation
            .as_ref()
            .is_some_and(|b| b.key_code == key_code && (b.matches(key_code, mods) || !down));
        let matched_normal = self
            .config
            .dictation
            .as_ref()
            .is_some_and(|b| b.key_code == key_code && (b.matches(key_code, mods) || !down));

        if matched_normal || matched_raw {
            let is_toggle = self.config.dictation_mode == "toggle";
            if down {
                if is_toggle {
                    if self.dictation_active {
                        self.dictation_active = false;
                        return Some(("dictation_stop", true));
                    }
                    self.dictation_active = true;
                    self.dictation_raw = matched_raw;
                    return Some((
                        if matched_raw {
                            "dictation_start_raw"
                        } else {
                            "dictation_start"
                        },
                        true,
                    ));
                }
                if self.dictation_down_at.is_none() {
                    self.dictation_down_at = Some(now);
                    self.dictation_active = true;
                    self.dictation_raw = matched_raw;
                    return Some((
                        if matched_raw {
                            "dictation_start_raw"
                        } else {
                            "dictation_start"
                        },
                        true,
                    ));
                }
                // Consume key auto-repeat while held.
                return Some(("noop", true));
            } else if !is_toggle && self.dictation_down_at.is_some() {
                let started = self.dictation_down_at.take().unwrap();
                self.dictation_active = false;
                if now.saturating_duration_since(started) < DICTATION_HOLD_THRESHOLD {
                    return Some(("dictation_cancel_short", true));
                }
                return Some(("dictation_stop", true));
            }
        }

        None
    }

    pub fn poll_hold_tick(&mut self, now: Instant) -> Option<&'static str> {
        if self.annotate_recording && !self.annotate_drawing {
            if let Some(started) = self.annotate_down_at {
                if now.saturating_duration_since(started) >= ANNOTATE_DRAW_HOLD_THRESHOLD {
                    self.annotate_drawing = true;
                    return Some("annotate_draw_start");
                }
            }
        }
        if self.handoff_active && !self.handoff_ptt_active {
            if let Some(started) = self.handoff_down_at {
                if now.saturating_duration_since(started) >= HANDOFF_PTT_HOLD_THRESHOLD {
                    self.handoff_ptt_active = true;
                    return Some("handoff_ptt_start");
                }
            }
        }
        None
    }
}

#[cfg(target_os = "macos")]
mod macos_tap {
    use super::*;
    use std::ffi::c_void;
    use std::ptr;
    use std::sync::mpsc::{self, Receiver, Sender};
    use std::thread;

    type CGEventTapProxy = *mut c_void;
    type CGEventRef = *mut c_void;
    type CFMachPortRef = *mut c_void;
    type CFRunLoopSourceRef = *mut c_void;
    type CFRunLoopRef = *mut c_void;

    const K_CG_SESSION_EVENT_TAP: u32 = 1;
    const K_CG_HEAD_INSERT_EVENT_TAP: u32 = 0;
    const K_CG_EVENT_TAP_OPTION_DEFAULT: u32 = 0;
    const K_CG_EVENT_KEY_DOWN: u32 = 10;
    const K_CG_EVENT_KEY_UP: u32 = 11;
    const K_CG_EVENT_TAP_DISABLED_BY_TIMEOUT: u32 = 0xFFFF_FFFE;
    const K_CG_EVENT_TAP_DISABLED_BY_USER_INPUT: u32 = 0xFFFF_FFFF;
    const K_CG_KEYBOARD_EVENT_KEYCODE: u32 = 9;
    const FLAG_SHIFT: u64 = 1 << 17;
    const FLAG_CONTROL: u64 = 1 << 18;
    const FLAG_ALTERNATE: u64 = 1 << 19;
    const FLAG_COMMAND: u64 = 1 << 20;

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
        fn CGEventGetFlags(event: CGEventRef) -> u64;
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

    struct TapContext {
        machine: Arc<Mutex<HotkeyStateMachine>>,
        tx: Sender<HotkeyEvent>,
        tap_port: *mut c_void,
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
        let ctx = &*(user_info as *const TapContext);
        if event_type == K_CG_EVENT_TAP_DISABLED_BY_TIMEOUT
            || event_type == K_CG_EVENT_TAP_DISABLED_BY_USER_INPUT
        {
            if !ctx.tap_port.is_null() {
                CGEventTapEnable(ctx.tap_port, true);
            }
            return event;
        }
        if event_type != K_CG_EVENT_KEY_DOWN && event_type != K_CG_EVENT_KEY_UP {
            return event;
        }
        let key_code = CGEventGetIntegerValueField(event, K_CG_KEYBOARD_EVENT_KEYCODE) as u16;
        let flags = CGEventGetFlags(event);
        let mods = ModifierState {
            shift: (flags & FLAG_SHIFT) != 0,
            control: (flags & FLAG_CONTROL) != 0,
            option: (flags & FLAG_ALTERNATE) != 0,
            command: (flags & FLAG_COMMAND) != 0,
        };
        let down = event_type == K_CG_EVENT_KEY_DOWN;
        if let Ok(mut machine) = ctx.machine.lock() {
            if let Some((action, consume)) = machine.on_key_event(key_code, down, mods, Instant::now()) {
                if action != "noop" && action != "annotate_key_down" {
                    let _ = ctx.tx.send(HotkeyEvent {
                        action: action.to_string(),
                        timestamp_ms: now_epoch_ms(),
                    });
                }
                if consume {
                    return ptr::null_mut();
                }
            }
        }
        event
    }

    struct TapRuntime {
        stop: Arc<AtomicBool>,
        machine: Arc<Mutex<HotkeyStateMachine>>,
        rx: Mutex<Receiver<HotkeyEvent>>,
    }

    static RUNTIME: OnceLock<Mutex<Option<TapRuntime>>> = OnceLock::new();

    fn runtime_slot() -> &'static Mutex<Option<TapRuntime>> {
        RUNTIME.get_or_init(|| Mutex::new(None))
    }

    pub fn start(config: HotkeyConfig) -> Result<(), String> {
        stop();
        let stop_flag = Arc::new(AtomicBool::new(false));
        let stop_worker = Arc::clone(&stop_flag);
        let machine = Arc::new(Mutex::new(HotkeyStateMachine::new(config)));
        let machine_worker = Arc::clone(&machine);
        let (tx, rx) = mpsc::channel();
        let (ready_tx, ready_rx) = mpsc::sync_channel::<Result<(), String>>(1);

        thread::Builder::new()
            .name("lilka-hotkey-tap".into())
            .spawn(move || {
                let mut ctx = Box::new(TapContext {
                    machine: Arc::clone(&machine_worker),
                    tx: tx.clone(),
                    tap_port: ptr::null_mut(),
                });
                let mask = (1u64 << K_CG_EVENT_KEY_DOWN) | (1u64 << K_CG_EVENT_KEY_UP);
                let tap = unsafe {
                    CGEventTapCreate(
                        K_CG_SESSION_EVENT_TAP,
                        K_CG_HEAD_INSERT_EVENT_TAP,
                        K_CG_EVENT_TAP_OPTION_DEFAULT,
                        mask,
                        callback,
                        (&mut *ctx as *mut TapContext).cast(),
                    )
                };
                if tap.is_null() {
                    let _ = ready_tx.send(Err(
                        "Could not create macOS keyboard event tap; grant Accessibility permission."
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
                    let _ = ready_tx.send(Err("Failed to create CFRunLoopSource".to_string()));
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
                    if let Ok(mut m) = machine_worker.lock() {
                        if let Some(action) = m.poll_hold_tick(Instant::now()) {
                            let _ = tx.send(HotkeyEvent {
                                action: action.to_string(),
                                timestamp_ms: now_epoch_ms(),
                            });
                        }
                    }
                }

                // Invalidate Mach port before releasing so macOS never leaks stale disabled taps (#2968).
                unsafe {
                    CGEventTapEnable(tap, false);
                    CFRunLoopRemoveSource(rl, source, kCFRunLoopCommonModes);
                    CFRelease(source.cast_const());
                    CFMachPortInvalidate(tap);
                    CFRelease(tap.cast_const());
                }
            })
            .map_err(|e| format!("Failed to spawn hotkey tap thread: {e}"))?;

        ready_rx
            .recv_timeout(Duration::from_secs(3))
            .map_err(|_| "Timed out starting hotkey tap".to_string())??;

        if let Ok(mut slot) = runtime_slot().lock() {
            *slot = Some(TapRuntime {
                stop: stop_flag,
                machine,
                rx: Mutex::new(rx),
            });
        }
        Ok(())
    }

    pub fn stop() {
        if let Ok(mut slot) = runtime_slot().lock() {
            if let Some(rt) = slot.take() {
                rt.stop.store(true, Ordering::Release);
            }
        }
    }

    pub fn update_config(config: HotkeyConfig) {
        if let Ok(slot) = runtime_slot().lock() {
            if let Some(rt) = slot.as_ref() {
                if let Ok(mut m) = rt.machine.lock() {
                    m.config = config;
                }
            }
        }
    }

    pub fn set_annotate_recording(active: bool) {
        if let Ok(slot) = runtime_slot().lock() {
            if let Some(rt) = slot.as_ref() {
                if let Ok(mut m) = rt.machine.lock() {
                    m.set_annotate_recording(active);
                }
            }
        }
    }

    pub fn set_annotate_drawing(active: bool) {
        if let Ok(slot) = runtime_slot().lock() {
            if let Some(rt) = slot.as_ref() {
                if let Ok(mut m) = rt.machine.lock() {
                    m.set_annotate_drawing(active);
                }
            }
        }
    }

    pub fn set_dictation_active(active: bool) {
        if let Ok(slot) = runtime_slot().lock() {
            if let Some(rt) = slot.as_ref() {
                if let Ok(mut m) = rt.machine.lock() {
                    m.set_dictation_active(active);
                }
            }
        }
    }

    pub fn set_handoff_active(active: bool) {
        if let Ok(slot) = runtime_slot().lock() {
            if let Some(rt) = slot.as_ref() {
                if let Ok(mut m) = rt.machine.lock() {
                    m.set_handoff_active(active);
                }
            }
        }
    }

    pub fn drain_events() -> Vec<HotkeyEvent> {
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
}

pub fn start_tap(config: HotkeyConfig) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        macos_tap::start(config)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = config;
        Err("Global event tap is only supported on macOS.".to_string())
    }
}

pub fn stop_tap() {
    #[cfg(target_os = "macos")]
    macos_tap::stop();
}

pub fn update_tap_config(config: HotkeyConfig) {
    #[cfg(target_os = "macos")]
    macos_tap::update_config(config);
    #[cfg(not(target_os = "macos"))]
    let _ = config;
}

pub fn set_tap_annotate_recording(active: bool) {
    #[cfg(target_os = "macos")]
    macos_tap::set_annotate_recording(active);
    #[cfg(not(target_os = "macos"))]
    let _ = active;
}

pub fn set_tap_annotate_drawing(active: bool) {
    #[cfg(target_os = "macos")]
    macos_tap::set_annotate_drawing(active);
    #[cfg(not(target_os = "macos"))]
    let _ = active;
}

pub fn set_tap_dictation_active(active: bool) {
    #[cfg(target_os = "macos")]
    macos_tap::set_dictation_active(active);
    #[cfg(not(target_os = "macos"))]
    let _ = active;
}

pub fn set_tap_handoff_active(active: bool) {
    #[cfg(target_os = "macos")]
    macos_tap::set_handoff_active(active);
    #[cfg(not(target_os = "macos"))]
    let _ = active;
}

pub fn drain_tap_events() -> Vec<HotkeyEvent> {
    #[cfg(target_os = "macos")]
    {
        macos_tap::drain_events()
    }
    #[cfg(not(target_os = "macos"))]
    {
        Vec::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hold_to_talk_distinguishes_short_tap_from_hold() {
        let mut sm = HotkeyStateMachine::new(HotkeyConfig::default());
        let mods = ModifierState {
            option: true,
            ..Default::default()
        };
        let t0 = Instant::now();
        assert_eq!(sm.on_key_event(0x31, true, mods, t0), Some(("dictation_start", true)));
        // Release after 100ms -> short tap cancel
        assert_eq!(
            sm.on_key_event(0x31, false, mods, t0 + Duration::from_millis(100)),
            Some(("dictation_cancel_short", true))
        );
        // Hold for 500ms -> normal stop
        assert_eq!(sm.on_key_event(0x31, true, mods, t0 + Duration::from_secs(1)), Some(("dictation_start", true)));
        assert_eq!(
            sm.on_key_event(0x31, false, mods, t0 + Duration::from_millis(1500)),
            Some(("dictation_stop", true))
        );
    }

    #[test]
    fn annotate_key_tap_starts_stops_and_hold_draws() {
        let mut sm = HotkeyStateMachine::new(HotkeyConfig::default());
        let mods = ModifierState {
            option: true,
            shift: true,
            ..Default::default()
        };
        let t0 = Instant::now();
        assert_eq!(sm.on_key_event(0x00, true, mods, t0), Some(("annotate_start", true)));
        // Press while recording and hold >= 250ms -> draw
        assert_eq!(
            sm.on_key_event(0x00, true, mods, t0 + Duration::from_secs(1)),
            Some(("annotate_key_down", true))
        );
        assert_eq!(
            sm.poll_hold_tick(t0 + Duration::from_millis(1300)),
            Some("annotate_draw_start")
        );
        assert_eq!(
            sm.on_key_event(0x00, false, mods, t0 + Duration::from_millis(1600)),
            Some(("annotate_draw_end", true))
        );
        // Short tap while recording -> stop
        assert_eq!(
            sm.on_key_event(0x00, true, mods, t0 + Duration::from_secs(2)),
            Some(("annotate_key_down", true))
        );
        assert_eq!(
            sm.on_key_event(0x00, false, mods, t0 + Duration::from_millis(2080)),
            Some(("annotate_stop", true))
        );
    }

    #[test]
    fn escape_exits_ui_pencil_first_and_cancels_annotation_second() {
        let mut sm = HotkeyStateMachine::new(HotkeyConfig::default());
        let no_mods = ModifierState::default();
        let t0 = Instant::now();
        sm.set_annotate_recording(true);
        sm.set_annotate_drawing(true);
        // First Esc exits drawing mode cleanly
        assert_eq!(
            sm.on_key_event(0x35, true, no_mods, t0),
            Some(("annotate_draw_end", true))
        );
        // Second Esc cancels the entire recording session
        assert_eq!(
            sm.on_key_event(0x35, true, no_mods, t0 + Duration::from_millis(100)),
            Some(("annotate_cancel", true))
        );
    }

    #[test]
    fn handoff_toggle_and_ptt_hold_release() {
        let mut sm = HotkeyStateMachine::new(HotkeyConfig::default());
        let ctrl = ModifierState {
            control: true,
            ..Default::default()
        };
        let t0 = Instant::now();

        // Inactive -> press Control+Space toggles active
        assert_eq!(
            sm.on_key_event(0x31, true, ctrl, t0),
            Some(("handoff_toggle", true))
        );
        // Key-up after initial activation press does not toggle off
        assert_eq!(
            sm.on_key_event(0x31, false, ctrl, t0 + Duration::from_millis(60)),
            None
        );

        // Active -> press and hold >= 250ms triggers PTT start, release emits PTT stop
        assert_eq!(
            sm.on_key_event(0x31, true, ctrl, t0 + Duration::from_secs(1)),
            Some(("noop", true))
        );
        assert_eq!(
            sm.poll_hold_tick(t0 + Duration::from_millis(1200)),
            None
        );
        assert_eq!(
            sm.poll_hold_tick(t0 + Duration::from_millis(1260)),
            Some("handoff_ptt_start")
        );
        assert_eq!(
            sm.on_key_event(0x31, false, ModifierState::default(), t0 + Duration::from_millis(1600)),
            Some(("handoff_ptt_stop", true))
        );

        // Active -> short tap (< 250ms) toggles session off
        assert_eq!(
            sm.on_key_event(0x31, true, ctrl, t0 + Duration::from_secs(2)),
            Some(("noop", true))
        );
        assert_eq!(
            sm.on_key_event(0x31, false, ctrl, t0 + Duration::from_millis(2090)),
            Some(("handoff_toggle", true))
        );

        // Inactive again -> pressing toggles back on
        assert_eq!(
            sm.on_key_event(0x31, true, ctrl, t0 + Duration::from_secs(3)),
            Some(("handoff_toggle", true))
        );
    }

    #[test]
    fn handoff_two_stage_escape_and_ptt_cancel() {
        let mut sm = HotkeyStateMachine::new(HotkeyConfig::default());
        let ctrl = ModifierState {
            control: true,
            ..Default::default()
        };
        let no_mods = ModifierState::default();
        let t0 = Instant::now();

        sm.set_handoff_active(true);

        // Active PTT cancelled by Esc -> handoff_interrupt_turn, session stays active
        assert_eq!(sm.on_key_event(0x31, true, ctrl, t0), Some(("noop", true)));
        assert_eq!(
            sm.poll_hold_tick(t0 + Duration::from_millis(260)),
            Some("handoff_ptt_start")
        );
        assert_eq!(
            sm.on_key_event(0x35, true, no_mods, t0 + Duration::from_millis(300)),
            Some(("handoff_interrupt_turn", true))
        );

        // 1st Esc outside PTT -> interrupts turn
        assert_eq!(
            sm.on_key_event(0x35, true, no_mods, t0 + Duration::from_secs(1)),
            Some(("handoff_interrupt_turn", true))
        );
        // After > 700ms window, Esc acts as 1st Esc again (does not stop session)
        assert_eq!(
            sm.on_key_event(0x35, true, no_mods, t0 + Duration::from_millis(1850)),
            Some(("handoff_interrupt_turn", true))
        );
        // 2nd Esc within 700ms -> stops Handoff session completely
        assert_eq!(
            sm.on_key_event(0x35, true, no_mods, t0 + Duration::from_millis(2200)),
            Some(("handoff_stop", true))
        );
        // Session is now inactive -> Esc passes through unconsumed
        assert_eq!(
            sm.on_key_event(0x35, true, no_mods, t0 + Duration::from_millis(2400)),
            None
        );
    }

    #[test]
    fn handoff_control_space_does_not_conflict_with_option_space_dictation() {
        let mut sm = HotkeyStateMachine::new(HotkeyConfig::default());
        let opt = ModifierState {
            option: true,
            ..Default::default()
        };
        let ctrl = ModifierState {
            control: true,
            ..Default::default()
        };
        let t0 = Instant::now();

        // Option+Space still runs dictation cleanly
        assert_eq!(
            sm.on_key_event(0x31, true, opt, t0),
            Some(("dictation_start", true))
        );
        assert_eq!(
            sm.on_key_event(0x31, false, opt, t0 + Duration::from_millis(400)),
            Some(("dictation_stop", true))
        );

        // Control+Space runs handoff cleanly
        assert_eq!(
            sm.on_key_event(0x31, true, ctrl, t0 + Duration::from_secs(1)),
            Some(("handoff_toggle", true))
        );
    }
}
