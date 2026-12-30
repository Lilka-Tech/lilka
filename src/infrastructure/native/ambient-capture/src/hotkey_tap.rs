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
pub const DOUBLE_TAP_WINDOW: Duration = Duration::from_millis(360);
pub const GENERIC_HOLD_THRESHOLD: Duration = Duration::from_millis(250);

pub const KEY_RIGHT_COMMAND: u16 = 0x36;
pub const KEY_LEFT_COMMAND: u16 = 0x37;
pub const KEY_LEFT_SHIFT: u16 = 0x38;
pub const KEY_CAPS_LOCK: u16 = 0x39;
pub const KEY_LEFT_OPTION: u16 = 0x3A;
pub const KEY_LEFT_CONTROL: u16 = 0x3B;
pub const KEY_RIGHT_SHIFT: u16 = 0x3C;
pub const KEY_RIGHT_OPTION: u16 = 0x3D;
pub const KEY_RIGHT_CONTROL: u16 = 0x3E;
pub const KEY_FN: u16 = 0x3F;

pub fn is_modifier_key_code(key_code: u16) -> bool {
    matches!(
        key_code,
        KEY_RIGHT_COMMAND
            | KEY_LEFT_COMMAND
            | KEY_LEFT_SHIFT
            | KEY_CAPS_LOCK
            | KEY_LEFT_OPTION
            | KEY_LEFT_CONTROL
            | KEY_RIGHT_SHIFT
            | KEY_RIGHT_OPTION
            | KEY_RIGHT_CONTROL
            | KEY_FN
    )
}

#[derive(Clone, Copy, Debug, Default, Eq, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum HotkeyTrigger {
    #[default]
    Tap,
    DoubleTap,
    Hold,
}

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
    #[serde(default, rename = "fn")]
    pub fn_key: bool,
    #[serde(default)]
    pub trigger: HotkeyTrigger,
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
    #[serde(default)]
    pub handoff_voice: Option<HotkeyBinding>,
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
                fn_key: false,
                trigger: HotkeyTrigger::Hold,
            }),
            dictation_mode: "hold".to_string(),
            raw_dictation: None,
            annotate: Some(HotkeyBinding {
                key_code: 0x00,
                command: false,
                option: true,
                control: false,
                shift: true,
                fn_key: false,
                trigger: HotkeyTrigger::Tap,
            }),
            meeting_toggle: Some(HotkeyBinding {
                key_code: 0x2E,
                command: false,
                option: true,
                control: false,
                shift: true,
                fn_key: false,
                trigger: HotkeyTrigger::Tap,
            }),
            paste_last: Some(HotkeyBinding {
                key_code: 0x09,
                command: false,
                option: true,
                control: false,
                shift: true,
                fn_key: false,
                trigger: HotkeyTrigger::Tap,
            }),
            handoff: Some(HotkeyBinding {
                key_code: 0x31,
                command: false,
                option: false,
                control: true,
                shift: false,
                fn_key: false,
                trigger: HotkeyTrigger::Tap,
            }),
            handoff_voice: None,
        }
    }
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HotkeyEvent {
    pub action: String,
    pub timestamp_ms: u64,
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CapturedKeyEvent {
    pub key_code: u16,
    pub command: bool,
    pub option: bool,
    pub control: bool,
    pub shift: bool,
    #[serde(rename = "fn")]
    pub fn_key: bool,
    pub is_modifier_only: bool,
    pub cancelled: bool,
}

#[derive(Clone, Copy, Debug, Default)]
pub struct ModifierState {
    pub command: bool,
    pub option: bool,
    pub control: bool,
    pub shift: bool,
    pub fn_key: bool,
}

impl ModifierState {
    pub fn without_own_modifier(self, key_code: u16) -> Self {
        match key_code {
            KEY_LEFT_COMMAND | KEY_RIGHT_COMMAND => Self {
                command: false,
                ..self
            },
            KEY_LEFT_OPTION | KEY_RIGHT_OPTION => Self {
                option: false,
                ..self
            },
            KEY_LEFT_CONTROL | KEY_RIGHT_CONTROL => Self {
                control: false,
                ..self
            },
            KEY_LEFT_SHIFT | KEY_RIGHT_SHIFT => Self {
                shift: false,
                ..self
            },
            KEY_FN => Self {
                fn_key: false,
                ..self
            },
            _ => self,
        }
    }

    pub fn has_any(self) -> bool {
        self.command || self.option || self.control || self.shift || self.fn_key
    }
}

impl HotkeyBinding {
    pub fn matches(&self, key_code: u16, mods: ModifierState) -> bool {
        let effective = mods.without_own_modifier(key_code);
        self.key_code == key_code
            && self.command == effective.command
            && self.option == effective.option
            && self.control == effective.control
            && self.shift == effective.shift
            && self.fn_key == effective.fn_key
    }

    pub fn has_any_modifier(&self) -> bool {
        self.command || self.option || self.control || self.shift || self.fn_key
    }
}

/// Pure, clock-injectable state machine for Tap, Double-Tap, and Hold hotkeys
/// across single keys, standalone modifiers, and multi-key chords.
#[derive(Default)]
pub struct HotkeyStateMachine {
    pub config: HotkeyConfig,
    pressed_modifier_key: Option<u16>,
    modifier_chord_dirty: bool,
    dictation_down_at: Option<Instant>,
    dictation_active: bool,
    dictation_raw: bool,
    dictation_mod_pending_raw: bool,
    dictation_mod_holding: bool,
    dictation_last_tap_at: Option<Instant>,
    dictation_wait_release: bool,
    annotate_recording: bool,
    annotate_down_at: Option<Instant>,
    annotate_drawing: bool,
    annotate_hold_started_session: bool,
    annotate_last_tap_at: Option<Instant>,
    annotate_mod_pending_key: bool,
    meeting_down_at: Option<Instant>,
    meeting_hold_fired: bool,
    meeting_last_tap_at: Option<Instant>,
    meeting_mod_pending_key: bool,
    paste_down_at: Option<Instant>,
    paste_hold_fired: bool,
    paste_last_tap_at: Option<Instant>,
    paste_mod_pending_key: bool,
    handoff_active: bool,
    handoff_down_at: Option<Instant>,
    handoff_ptt_active: bool,
    handoff_hold_started_ptt: bool,
    handoff_last_tap_at: Option<Instant>,
    handoff_mod_pending_key: bool,
    last_handoff_esc_at: Option<Instant>,
    handoff_voice_down_at: Option<Instant>,
    handoff_voice_ptt_active: bool,
    handoff_voice_mod_holding: bool,
    handoff_voice_last_tap_at: Option<Instant>,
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
            self.annotate_hold_started_session = false;
            self.annotate_mod_pending_key = false;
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
            self.dictation_mod_holding = false;
            self.dictation_wait_release = false;
        }
    }

    pub fn set_handoff_active(&mut self, active: bool) {
        self.handoff_active = active;
        self.handoff_down_at = None;
        self.handoff_ptt_active = false;
        self.handoff_hold_started_ptt = false;
        self.handoff_mod_pending_key = false;
        self.last_handoff_esc_at = None;
    }

    fn effective_dictation_trigger(&self, binding: &HotkeyBinding) -> HotkeyTrigger {
        if binding.trigger == HotkeyTrigger::Hold && self.config.dictation_mode == "toggle" {
            return HotkeyTrigger::Tap;
        }
        binding.trigger
    }

    fn cancel_pending_modifier_holds(&mut self) {
        self.modifier_chord_dirty = true;
        if self.dictation_mod_holding && !self.dictation_active {
            self.dictation_down_at = None;
            self.dictation_mod_holding = false;
        }
        if self.handoff_voice_mod_holding && !self.handoff_voice_ptt_active {
            self.handoff_voice_down_at = None;
            self.handoff_voice_mod_holding = false;
        }
        if self.handoff_mod_pending_key && !self.handoff_ptt_active {
            self.handoff_down_at = None;
            self.handoff_mod_pending_key = false;
        }
        if self.annotate_mod_pending_key && !self.annotate_drawing && !self.annotate_hold_started_session {
            self.annotate_down_at = None;
            self.annotate_mod_pending_key = false;
        }
        if self.meeting_mod_pending_key && !self.meeting_hold_fired {
            self.meeting_down_at = None;
            self.meeting_mod_pending_key = false;
        }
        if self.paste_mod_pending_key && !self.paste_hold_fired {
            self.paste_down_at = None;
            self.paste_mod_pending_key = false;
        }
    }

    fn consume_double_tap(slot: &mut Option<Instant>, now: Instant) -> bool {
        if let Some(prev) = *slot {
            if now.saturating_duration_since(prev) <= DOUBLE_TAP_WINDOW {
                *slot = None;
                return true;
            }
        }
        *slot = Some(now);
        false
    }

    fn handle_simple_binding(
        binding: &HotkeyBinding,
        action: &'static str,
        key_code: u16,
        down: bool,
        mods: ModifierState,
        now: Instant,
        chord_dirty: bool,
        down_at: &mut Option<Instant>,
        hold_fired: &mut bool,
        last_tap_at: &mut Option<Instant>,
        mod_pending: &mut bool,
    ) -> Option<(&'static str, bool)> {
        let is_mod = is_modifier_key_code(binding.key_code);
        let should_consume = !is_mod && (binding.has_any_modifier() || binding.trigger != HotkeyTrigger::DoubleTap);

        if down && binding.matches(key_code, mods) {
            match binding.trigger {
                HotkeyTrigger::Tap => {
                    if is_mod {
                        *mod_pending = true;
                        return None;
                    }
                    if down_at.is_none() {
                        *down_at = Some(now);
                        return Some((action, should_consume));
                    }
                    return Some(("noop", should_consume));
                }
                HotkeyTrigger::DoubleTap => {
                    if is_mod {
                        *mod_pending = true;
                        return None;
                    }
                    if down_at.is_none() {
                        *down_at = Some(now);
                        if Self::consume_double_tap(last_tap_at, now) {
                            return Some((action, !is_mod));
                        }
                    }
                    return None;
                }
                HotkeyTrigger::Hold => {
                    if down_at.is_none() {
                        *down_at = Some(now);
                        *hold_fired = false;
                        *mod_pending = is_mod;
                    }
                    return if is_mod { None } else { Some(("noop", should_consume)) };
                }
            }
        }

        if !down && binding.key_code == key_code {
            match binding.trigger {
                HotkeyTrigger::Tap => {
                    if is_mod {
                        let was_pending = *mod_pending;
                        *mod_pending = false;
                        if was_pending && !chord_dirty {
                            return Some((action, false));
                        }
                    } else {
                        *down_at = None;
                    }
                }
                HotkeyTrigger::DoubleTap => {
                    if is_mod {
                        let was_pending = *mod_pending;
                        *mod_pending = false;
                        if was_pending && !chord_dirty && Self::consume_double_tap(last_tap_at, now) {
                            return Some((action, false));
                        }
                    } else {
                        *down_at = None;
                    }
                }
                HotkeyTrigger::Hold => {
                    if down_at.take().is_some() {
                        *hold_fired = false;
                        *mod_pending = false;
                        return if is_mod { None } else { Some(("noop", should_consume)) };
                    }
                }
            }
        }

        None
    }

    pub fn on_key_event(
        &mut self,
        key_code: u16,
        down: bool,
        mods: ModifierState,
        now: Instant,
    ) -> Option<(&'static str, bool)> {
        let was_chord_dirty = self.modifier_chord_dirty;
        if down {
            if is_modifier_key_code(key_code) {
                if let Some(prev) = self.pressed_modifier_key {
                    if prev != key_code {
                        self.cancel_pending_modifier_holds();
                    }
                } else {
                    self.pressed_modifier_key = Some(key_code);
                    self.modifier_chord_dirty = false;
                }
            } else if self.pressed_modifier_key.is_some() {
                self.cancel_pending_modifier_holds();
            }
        } else if self.pressed_modifier_key == Some(key_code) {
            self.pressed_modifier_key = None;
            self.modifier_chord_dirty = false;
        }

        // Escape (0x35):
        // 1. Cancels active dictation.
        // 2. Exits drawing mode if currently drawing (both hold-to-draw and UI pencil toggle).
        // 3. Cancels the active annotated screen capture if recording without drawing.
        // 4. Interrupts Handoff turn / PTT on 1st Esc, stops Handoff session on 2nd Esc.
        if down && key_code == 0x35 {
            if self.dictation_active || self.dictation_down_at.is_some() {
                self.dictation_active = false;
                self.dictation_down_at = None;
                self.dictation_mod_holding = false;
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
                self.annotate_hold_started_session = false;
                return Some(("annotate_cancel", true));
            }
            if self.handoff_active || self.handoff_voice_ptt_active {
                if self.handoff_ptt_active || self.handoff_voice_ptt_active {
                    self.handoff_ptt_active = false;
                    self.handoff_voice_ptt_active = false;
                    self.handoff_down_at = None;
                    self.handoff_voice_down_at = None;
                    self.handoff_voice_mod_holding = false;
                    self.handoff_hold_started_ptt = false;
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

        if let Some(binding) = self.config.paste_last.clone() {
            if let Some(res) = Self::handle_simple_binding(
                &binding,
                "paste_last",
                key_code,
                down,
                mods,
                now,
                was_chord_dirty,
                &mut self.paste_down_at,
                &mut self.paste_hold_fired,
                &mut self.paste_last_tap_at,
                &mut self.paste_mod_pending_key,
            ) {
                return Some(res);
            }
        }

        if let Some(binding) = self.config.meeting_toggle.clone() {
            if let Some(res) = Self::handle_simple_binding(
                &binding,
                "meeting_toggle",
                key_code,
                down,
                mods,
                now,
                was_chord_dirty,
                &mut self.meeting_down_at,
                &mut self.meeting_hold_fired,
                &mut self.meeting_last_tap_at,
                &mut self.meeting_mod_pending_key,
            ) {
                return Some(res);
            }
        }

        if let Some(binding) = self.config.annotate.clone() {
            if let Some(res) = self.handle_annotate_event(&binding, key_code, down, mods, now, was_chord_dirty) {
                return Some(res);
            }
        }

        if let Some(binding) = self.config.handoff_voice.clone() {
            if let Some(res) = self.handle_handoff_voice_event(&binding, key_code, down, mods, now, was_chord_dirty) {
                return Some(res);
            }
        }

        if let Some(binding) = self.config.handoff.clone() {
            if let Some(res) = self.handle_handoff_event(&binding, key_code, down, mods, now, was_chord_dirty) {
                return Some(res);
            }
        }

        if let Some(res) = self.handle_dictation_event(key_code, down, mods, now, was_chord_dirty) {
            return Some(res);
        }

        None
    }

    fn handle_annotate_event(
        &mut self,
        binding: &HotkeyBinding,
        key_code: u16,
        down: bool,
        mods: ModifierState,
        now: Instant,
        chord_dirty: bool,
    ) -> Option<(&'static str, bool)> {
        if binding.key_code != key_code {
            return None;
        }
        let is_mod = is_modifier_key_code(binding.key_code);
        let consume = !is_mod && (binding.has_any_modifier() || binding.trigger != HotkeyTrigger::DoubleTap);

        match binding.trigger {
            HotkeyTrigger::Hold => {
                if down && binding.matches(key_code, mods) {
                    if self.annotate_down_at.is_none() {
                        self.annotate_down_at = Some(now);
                        self.annotate_hold_started_session = false;
                        self.annotate_mod_pending_key = is_mod;
                    }
                    return if is_mod { None } else { Some(("annotate_key_down", consume)) };
                }
                if !down && self.annotate_down_at.take().is_some() {
                    self.annotate_mod_pending_key = false;
                    if self.annotate_hold_started_session {
                        self.annotate_hold_started_session = false;
                        self.annotate_recording = false;
                        return Some(("annotate_stop", !is_mod));
                    }
                    return if is_mod { None } else { Some(("noop", consume)) };
                }
            }
            HotkeyTrigger::DoubleTap => {
                if down && binding.matches(key_code, mods) {
                    if !self.annotate_recording {
                        if is_mod {
                            self.annotate_mod_pending_key = true;
                            return None;
                        }
                        if self.annotate_down_at.is_none() {
                            self.annotate_down_at = Some(now);
                            if Self::consume_double_tap(&mut self.annotate_last_tap_at, now) {
                                self.annotate_recording = true;
                                self.annotate_down_at = None;
                                return Some(("annotate_start", !is_mod));
                            }
                        }
                        return None;
                    }
                    if self.annotate_down_at.is_none() {
                        self.annotate_down_at = Some(now);
                        self.annotate_mod_pending_key = is_mod;
                    }
                    return if is_mod { None } else { Some(("annotate_key_down", true)) };
                }
                if !down {
                    if !self.annotate_recording {
                        let was_pending = self.annotate_mod_pending_key;
                        self.annotate_mod_pending_key = false;
                        self.annotate_down_at = None;
                        if is_mod && was_pending && !chord_dirty && Self::consume_double_tap(&mut self.annotate_last_tap_at, now) {
                            self.annotate_recording = true;
                            return Some(("annotate_start", false));
                        }
                        return None;
                    }
                    if let Some(started) = self.annotate_down_at.take() {
                        self.annotate_mod_pending_key = false;
                        if self.annotate_drawing || now.saturating_duration_since(started) >= ANNOTATE_DRAW_HOLD_THRESHOLD {
                            self.annotate_drawing = false;
                            return Some(("annotate_draw_end", !is_mod));
                        }
                        if (!is_mod || !chord_dirty) && Self::consume_double_tap(&mut self.annotate_last_tap_at, now) {
                            self.annotate_recording = false;
                            return Some(("annotate_stop", !is_mod));
                        }
                    }
                }
            }
            HotkeyTrigger::Tap => {
                if down && binding.matches(key_code, mods) {
                    if !self.annotate_recording {
                        if is_mod {
                            self.annotate_mod_pending_key = true;
                            return None;
                        }
                        self.annotate_recording = true;
                        self.annotate_down_at = None;
                        return Some(("annotate_start", consume));
                    }
                    if self.annotate_down_at.is_none() {
                        self.annotate_down_at = Some(now);
                        self.annotate_mod_pending_key = is_mod;
                    }
                    return if is_mod { None } else { Some(("annotate_key_down", consume)) };
                }
                if !down {
                    if is_mod && !self.annotate_recording {
                        let was_pending = self.annotate_mod_pending_key;
                        self.annotate_mod_pending_key = false;
                        if was_pending && !chord_dirty {
                            self.annotate_recording = true;
                            return Some(("annotate_start", false));
                        }
                        return None;
                    }
                    if let Some(started) = self.annotate_down_at.take() {
                        self.annotate_mod_pending_key = false;
                        if self.annotate_drawing || now.saturating_duration_since(started) >= ANNOTATE_DRAW_HOLD_THRESHOLD {
                            self.annotate_drawing = false;
                            return Some(("annotate_draw_end", !is_mod));
                        }
                        if !is_mod || !chord_dirty {
                            self.annotate_recording = false;
                            return Some(("annotate_stop", !is_mod));
                        }
                    }
                }
            }
        }
        None
    }

    fn handle_handoff_voice_event(
        &mut self,
        binding: &HotkeyBinding,
        key_code: u16,
        down: bool,
        mods: ModifierState,
        now: Instant,
        chord_dirty: bool,
    ) -> Option<(&'static str, bool)> {
        if binding.key_code != key_code {
            return None;
        }
        let is_mod = is_modifier_key_code(binding.key_code);
        let consume = !is_mod && (binding.has_any_modifier() || binding.trigger != HotkeyTrigger::DoubleTap);

        match binding.trigger {
            HotkeyTrigger::Hold => {
                if down && binding.matches(key_code, mods) {
                    self.last_handoff_esc_at = None;
                    if is_mod {
                        if self.handoff_voice_down_at.is_none() && !self.handoff_voice_ptt_active {
                            self.handoff_voice_down_at = Some(now);
                            self.handoff_voice_mod_holding = true;
                        }
                        return None;
                    }
                    if self.handoff_voice_down_at.is_none() {
                        self.handoff_voice_down_at = Some(now);
                        self.handoff_voice_ptt_active = true;
                        return Some(("handoff_ptt_start", consume));
                    }
                    return Some(("noop", consume));
                }
                if !down {
                    self.handoff_voice_mod_holding = false;
                    let had_down = self.handoff_voice_down_at.take().is_some();
                    if self.handoff_voice_ptt_active {
                        self.handoff_voice_ptt_active = false;
                        return Some(("handoff_ptt_stop", !is_mod));
                    }
                    if had_down && !is_mod {
                        return Some(("noop", consume));
                    }
                }
            }
            HotkeyTrigger::Tap => {
                if down && binding.matches(key_code, mods) {
                    if is_mod {
                        self.handoff_voice_down_at = Some(now);
                        return None;
                    }
                    if self.handoff_voice_down_at.is_none() {
                        self.handoff_voice_down_at = Some(now);
                        return Some(("handoff_ptt_toggle", consume));
                    }
                    return Some(("noop", consume));
                }
                if !down {
                    let had_down = self.handoff_voice_down_at.take().is_some();
                    if is_mod && had_down && !chord_dirty {
                        return Some(("handoff_ptt_toggle", false));
                    }
                }
            }
            HotkeyTrigger::DoubleTap => {
                if down && binding.matches(key_code, mods) {
                    if is_mod {
                        self.handoff_voice_down_at = Some(now);
                        return None;
                    }
                    if self.handoff_voice_down_at.is_none() {
                        self.handoff_voice_down_at = Some(now);
                        if Self::consume_double_tap(&mut self.handoff_voice_last_tap_at, now) {
                            return Some(("handoff_ptt_toggle", true));
                        }
                    }
                    return None;
                }
                if !down {
                    let had_down = self.handoff_voice_down_at.take().is_some();
                    if is_mod && had_down && !chord_dirty && Self::consume_double_tap(&mut self.handoff_voice_last_tap_at, now) {
                        return Some(("handoff_ptt_toggle", false));
                    }
                }
            }
        }
        None
    }

    fn handle_handoff_event(
        &mut self,
        binding: &HotkeyBinding,
        key_code: u16,
        down: bool,
        mods: ModifierState,
        now: Instant,
        chord_dirty: bool,
    ) -> Option<(&'static str, bool)> {
        if binding.key_code != key_code {
            return None;
        }
        let is_mod = is_modifier_key_code(binding.key_code);
        let consume = !is_mod && (binding.has_any_modifier() || binding.trigger != HotkeyTrigger::DoubleTap);

        match binding.trigger {
            HotkeyTrigger::Hold => {
                if down && binding.matches(key_code, mods) {
                    self.last_handoff_esc_at = None;
                    if self.handoff_down_at.is_none() {
                        self.handoff_down_at = Some(now);
                        self.handoff_hold_started_ptt = false;
                        self.handoff_mod_pending_key = is_mod;
                    }
                    return if is_mod { None } else { Some(("noop", consume)) };
                }
                if !down && self.handoff_down_at.take().is_some() {
                    self.handoff_mod_pending_key = false;
                    if self.handoff_ptt_active || self.handoff_hold_started_ptt {
                        self.handoff_ptt_active = false;
                        self.handoff_hold_started_ptt = false;
                        return Some(("handoff_ptt_stop", !is_mod));
                    }
                    return if is_mod { None } else { Some(("noop", consume)) };
                }
            }
            HotkeyTrigger::DoubleTap => {
                if down && binding.matches(key_code, mods) {
                    self.last_handoff_esc_at = None;
                    if is_mod {
                        if self.handoff_down_at.is_none() {
                            self.handoff_down_at = Some(now);
                            self.handoff_mod_pending_key = true;
                        }
                        return None;
                    }
                    if self.handoff_down_at.is_none() {
                        self.handoff_down_at = Some(now);
                        if !self.handoff_active {
                            if Self::consume_double_tap(&mut self.handoff_last_tap_at, now) {
                                self.handoff_active = true;
                                self.handoff_down_at = None;
                                return Some(("handoff_toggle", true));
                            }
                            return None;
                        }
                        return Some(("noop", true));
                    }
                    return Some(("noop", consume));
                }
                if !down && self.handoff_down_at.take().is_some() {
                    let was_pending = self.handoff_mod_pending_key;
                    self.handoff_mod_pending_key = false;
                    if self.handoff_ptt_active {
                        self.handoff_ptt_active = false;
                        return Some(("handoff_ptt_stop", !is_mod));
                    }
                    if is_mod && !was_pending && !self.handoff_active {
                        return None;
                    }
                    if (!is_mod || !chord_dirty) && Self::consume_double_tap(&mut self.handoff_last_tap_at, now) {
                        self.handoff_active = !self.handoff_active;
                        self.last_handoff_esc_at = None;
                        return Some(("handoff_toggle", !is_mod));
                    }
                }
            }
            HotkeyTrigger::Tap => {
                if down && binding.matches(key_code, mods) {
                    self.last_handoff_esc_at = None;
                    if !self.handoff_active {
                        if is_mod {
                            self.handoff_mod_pending_key = true;
                            return None;
                        }
                        self.handoff_active = true;
                        self.handoff_down_at = None;
                        self.handoff_ptt_active = false;
                        return Some(("handoff_toggle", consume));
                    }
                    if self.handoff_down_at.is_none() {
                        self.handoff_down_at = Some(now);
                        self.handoff_mod_pending_key = is_mod;
                    }
                    return if is_mod { None } else { Some(("noop", consume)) };
                }
                if !down {
                    if is_mod && !self.handoff_active {
                        let was_pending = self.handoff_mod_pending_key;
                        self.handoff_mod_pending_key = false;
                        if was_pending && !chord_dirty {
                            self.handoff_active = true;
                            self.handoff_ptt_active = false;
                            return Some(("handoff_toggle", false));
                        }
                        return None;
                    }
                    if let Some(started) = self.handoff_down_at.take() {
                        self.handoff_mod_pending_key = false;
                        if self.handoff_ptt_active
                            || now.saturating_duration_since(started) >= HANDOFF_PTT_HOLD_THRESHOLD
                        {
                            self.handoff_ptt_active = false;
                            return Some(("handoff_ptt_stop", !is_mod));
                        }
                        if !is_mod || !chord_dirty {
                            self.handoff_active = false;
                            self.handoff_ptt_active = false;
                            self.last_handoff_esc_at = None;
                            return Some(("handoff_toggle", !is_mod));
                        }
                    }
                }
            }
        }
        None
    }

    fn handle_dictation_event(
        &mut self,
        key_code: u16,
        down: bool,
        mods: ModifierState,
        now: Instant,
        chord_dirty: bool,
    ) -> Option<(&'static str, bool)> {
        let matched_raw_binding = self
            .config
            .raw_dictation
            .clone()
            .filter(|b| b.key_code == key_code && (b.matches(key_code, mods) || !down));
        let matched_normal_binding = self
            .config
            .dictation
            .clone()
            .filter(|b| b.key_code == key_code && (b.matches(key_code, mods) || !down));

        let is_raw = matched_raw_binding.is_some();
        let Some(binding) = matched_raw_binding.or(matched_normal_binding) else {
            return None;
        };

        let is_mod = is_modifier_key_code(binding.key_code);
        let trigger = self.effective_dictation_trigger(&binding);
        let consume = !is_mod && (binding.has_any_modifier() || trigger != HotkeyTrigger::DoubleTap);
        let start_action = if is_raw {
            "dictation_start_raw"
        } else {
            "dictation_start"
        };

        match trigger {
            HotkeyTrigger::Tap => {
                if down {
                    if is_mod {
                        if self.dictation_down_at.is_none() {
                            self.dictation_down_at = Some(now);
                            self.dictation_mod_pending_raw = is_raw;
                        }
                        return None;
                    }
                    if self.dictation_wait_release {
                        return Some(("noop", consume));
                    }
                    self.dictation_wait_release = true;
                    if self.dictation_active {
                        self.dictation_active = false;
                        return Some(("dictation_stop", consume));
                    }
                    self.dictation_active = true;
                    self.dictation_raw = is_raw;
                    return Some((start_action, consume));
                }
                self.dictation_wait_release = false;
                if is_mod && self.dictation_down_at.take().is_some() && !chord_dirty {
                    if self.dictation_active {
                        self.dictation_active = false;
                        return Some(("dictation_stop", false));
                    }
                    self.dictation_active = true;
                    self.dictation_raw = self.dictation_mod_pending_raw;
                    return Some((
                        if self.dictation_mod_pending_raw {
                            "dictation_start_raw"
                        } else {
                            "dictation_start"
                        },
                        false,
                    ));
                }
            }
            HotkeyTrigger::DoubleTap => {
                if down {
                    if is_mod {
                        if self.dictation_down_at.is_none() {
                            self.dictation_down_at = Some(now);
                            self.dictation_mod_pending_raw = is_raw;
                        }
                        return None;
                    }
                    if self.dictation_wait_release {
                        return None;
                    }
                    self.dictation_wait_release = true;
                    if Self::consume_double_tap(&mut self.dictation_last_tap_at, now) {
                        if self.dictation_active {
                            self.dictation_active = false;
                            return Some(("dictation_stop", true));
                        }
                        self.dictation_active = true;
                        self.dictation_raw = is_raw;
                        return Some((start_action, true));
                    }
                    return None;
                }
                self.dictation_wait_release = false;
                if is_mod && self.dictation_down_at.take().is_some() && !chord_dirty {
                    if Self::consume_double_tap(&mut self.dictation_last_tap_at, now) {
                        if self.dictation_active {
                            self.dictation_active = false;
                            return Some(("dictation_stop", false));
                        }
                        self.dictation_active = true;
                        self.dictation_raw = self.dictation_mod_pending_raw;
                        return Some((
                            if self.dictation_mod_pending_raw {
                                "dictation_start_raw"
                            } else {
                                "dictation_start"
                            },
                            false,
                        ));
                    }
                }
            }
            HotkeyTrigger::Hold => {
                if down {
                    if self.dictation_down_at.is_none() {
                        self.dictation_down_at = Some(now);
                        if is_mod {
                            self.dictation_mod_holding = true;
                            self.dictation_mod_pending_raw = is_raw;
                            return None;
                        }
                        self.dictation_active = true;
                        self.dictation_raw = is_raw;
                        return Some((start_action, consume));
                    }
                    return if is_mod { None } else { Some(("noop", consume)) };
                }
                if let Some(started) = self.dictation_down_at.take() {
                    if is_mod {
                        self.dictation_mod_holding = false;
                        if self.dictation_active {
                            self.dictation_active = false;
                            return Some(("dictation_stop", false));
                        }
                        return None;
                    }
                    self.dictation_active = false;
                    if now.saturating_duration_since(started) < DICTATION_HOLD_THRESHOLD {
                        return Some(("dictation_cancel_short", consume));
                    }
                    return Some(("dictation_stop", consume));
                }
            }
        }

        None
    }

    pub fn poll_hold_tick(&mut self, now: Instant) -> Option<&'static str> {
        if self.dictation_mod_holding && !self.dictation_active && !self.modifier_chord_dirty {
            if let Some(started) = self.dictation_down_at {
                if now.saturating_duration_since(started) >= DICTATION_HOLD_THRESHOLD {
                    self.dictation_active = true;
                    self.dictation_raw = self.dictation_mod_pending_raw;
                    return Some(if self.dictation_mod_pending_raw {
                        "dictation_start_raw"
                    } else {
                        "dictation_start"
                    });
                }
            }
        }
        if self.handoff_voice_mod_holding && !self.handoff_voice_ptt_active && !self.modifier_chord_dirty {
            if let Some(started) = self.handoff_voice_down_at {
                if now.saturating_duration_since(started) >= HANDOFF_PTT_HOLD_THRESHOLD {
                    self.handoff_voice_ptt_active = true;
                    return Some("handoff_ptt_start");
                }
            }
        }
        if let Some(binding) = &self.config.annotate {
            if binding.trigger == HotkeyTrigger::Hold && !self.annotate_hold_started_session {
                let dirty_mod = is_modifier_key_code(binding.key_code) && self.modifier_chord_dirty;
                if !dirty_mod {
                    if let Some(started) = self.annotate_down_at {
                        if now.saturating_duration_since(started) >= ANNOTATE_DRAW_HOLD_THRESHOLD {
                            self.annotate_hold_started_session = true;
                            self.annotate_recording = true;
                            return Some("annotate_start");
                        }
                    }
                }
            }
        }
        if self.annotate_recording && !self.annotate_drawing {
            let annotate_is_hold = self
                .config
                .annotate
                .as_ref()
                .is_some_and(|b| b.trigger == HotkeyTrigger::Hold);
            if !annotate_is_hold {
                let dirty_mod = self
                    .config
                    .annotate
                    .as_ref()
                    .is_some_and(|b| is_modifier_key_code(b.key_code) && self.modifier_chord_dirty);
                if !dirty_mod {
                    if let Some(started) = self.annotate_down_at {
                        if now.saturating_duration_since(started) >= ANNOTATE_DRAW_HOLD_THRESHOLD {
                            self.annotate_drawing = true;
                            return Some("annotate_draw_start");
                        }
                    }
                }
            }
        }
        if let Some(binding) = &self.config.handoff {
            let dirty_mod = is_modifier_key_code(binding.key_code) && self.modifier_chord_dirty;
            if !dirty_mod {
                if binding.trigger == HotkeyTrigger::Hold && !self.handoff_hold_started_ptt {
                    if let Some(started) = self.handoff_down_at {
                        if now.saturating_duration_since(started) >= HANDOFF_PTT_HOLD_THRESHOLD {
                            self.handoff_hold_started_ptt = true;
                            self.handoff_ptt_active = true;
                            self.handoff_active = true;
                            return Some("handoff_ptt_start");
                        }
                    }
                } else if self.handoff_active && !self.handoff_ptt_active {
                    if let Some(started) = self.handoff_down_at {
                        if now.saturating_duration_since(started) >= HANDOFF_PTT_HOLD_THRESHOLD {
                            self.handoff_ptt_active = true;
                            return Some("handoff_ptt_start");
                        }
                    }
                }
            }
        }
        if let Some(binding) = &self.config.meeting_toggle {
            if binding.trigger == HotkeyTrigger::Hold && !self.meeting_hold_fired {
                let dirty_mod = is_modifier_key_code(binding.key_code) && self.modifier_chord_dirty;
                if !dirty_mod {
                    if let Some(started) = self.meeting_down_at {
                        if now.saturating_duration_since(started) >= GENERIC_HOLD_THRESHOLD {
                            self.meeting_hold_fired = true;
                            return Some("meeting_toggle");
                        }
                    }
                }
            }
        }
        if let Some(binding) = &self.config.paste_last {
            if binding.trigger == HotkeyTrigger::Hold && !self.paste_hold_fired {
                let dirty_mod = is_modifier_key_code(binding.key_code) && self.modifier_chord_dirty;
                if !dirty_mod {
                    if let Some(started) = self.paste_down_at {
                        if now.saturating_duration_since(started) >= GENERIC_HOLD_THRESHOLD {
                            self.paste_hold_fired = true;
                            return Some("paste_last");
                        }
                    }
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
    const K_CG_EVENT_FLAGS_CHANGED: u32 = 12;
    const K_CG_EVENT_TAP_DISABLED_BY_TIMEOUT: u32 = 0xFFFF_FFFE;
    const K_CG_EVENT_TAP_DISABLED_BY_USER_INPUT: u32 = 0xFFFF_FFFF;
    const K_CG_KEYBOARD_EVENT_KEYCODE: u32 = 9;
    const FLAG_ALPHA_SHIFT: u64 = 1 << 16;
    const FLAG_SHIFT: u64 = 1 << 17;
    const FLAG_CONTROL: u64 = 1 << 18;
    const FLAG_ALTERNATE: u64 = 1 << 19;
    const FLAG_COMMAND: u64 = 1 << 20;
    const FLAG_SECONDARY_FN: u64 = 1 << 23;

    const NX_DEVICELCTLKEYMASK: u64 = 0x0000_0001;
    const NX_DEVICELSHIFTKEYMASK: u64 = 0x0000_0002;
    const NX_DEVICERSHIFTKEYMASK: u64 = 0x0000_0004;
    const NX_DEVICELCMDKEYMASK: u64 = 0x0000_0008;
    const NX_DEVICERCMDKEYMASK: u64 = 0x0000_0010;
    const NX_DEVICELALTKEYMASK: u64 = 0x0000_0020;
    const NX_DEVICERALTKEYMASK: u64 = 0x0000_0040;
    const NX_DEVICERCTLKEYMASK: u64 = 0x0000_2000;
    const NX_DEVICE_MOD_MASK: u64 = NX_DEVICELCTLKEYMASK
        | NX_DEVICELSHIFTKEYMASK
        | NX_DEVICERSHIFTKEYMASK
        | NX_DEVICELCMDKEYMASK
        | NX_DEVICERCMDKEYMASK
        | NX_DEVICELALTKEYMASK
        | NX_DEVICERALTKEYMASK
        | NX_DEVICERCTLKEYMASK;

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

    #[derive(Default)]
    struct CaptureState {
        pending_mod: Option<(u16, ModifierState)>,
        dirty: bool,
    }

    struct TapContext {
        machine: Arc<Mutex<HotkeyStateMachine>>,
        tx: Sender<HotkeyEvent>,
        capture_mode: Arc<AtomicBool>,
        capture_state: Arc<Mutex<CaptureState>>,
        capture_tx: Sender<CapturedKeyEvent>,
        fn_held: AtomicBool,
        tap_port: *mut c_void,
    }

    fn now_epoch_ms() -> u64 {
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0)
    }

    fn is_modifier_down_from_flags(key_code: u16, flags: u64) -> Option<bool> {
        let has_device_bits = (flags & NX_DEVICE_MOD_MASK) != 0;
        let bit = match key_code {
            KEY_LEFT_CONTROL => {
                if has_device_bits {
                    NX_DEVICELCTLKEYMASK
                } else {
                    FLAG_CONTROL
                }
            }
            KEY_RIGHT_CONTROL => {
                if has_device_bits {
                    NX_DEVICERCTLKEYMASK
                } else {
                    FLAG_CONTROL
                }
            }
            KEY_LEFT_SHIFT => {
                if has_device_bits {
                    NX_DEVICELSHIFTKEYMASK
                } else {
                    FLAG_SHIFT
                }
            }
            KEY_RIGHT_SHIFT => {
                if has_device_bits {
                    NX_DEVICERSHIFTKEYMASK
                } else {
                    FLAG_SHIFT
                }
            }
            KEY_LEFT_COMMAND => {
                if has_device_bits {
                    NX_DEVICELCMDKEYMASK
                } else {
                    FLAG_COMMAND
                }
            }
            KEY_RIGHT_COMMAND => {
                if has_device_bits {
                    NX_DEVICERCMDKEYMASK
                } else {
                    FLAG_COMMAND
                }
            }
            KEY_LEFT_OPTION => {
                if has_device_bits {
                    NX_DEVICELALTKEYMASK
                } else {
                    FLAG_ALTERNATE
                }
            }
            KEY_RIGHT_OPTION => {
                if has_device_bits {
                    NX_DEVICERALTKEYMASK
                } else {
                    FLAG_ALTERNATE
                }
            }
            KEY_FN => FLAG_SECONDARY_FN,
            KEY_CAPS_LOCK => FLAG_ALPHA_SHIFT,
            _ => return None,
        };
        Some((flags & bit) != 0)
    }

    fn handle_capture_event(
        ctx: &TapContext,
        key_code: u16,
        event_type: u32,
        down: bool,
        mods: ModifierState,
    ) -> bool {
        if event_type == K_CG_EVENT_KEY_DOWN {
            if let Ok(mut state) = ctx.capture_state.lock() {
                state.pending_mod = None;
                state.dirty = true;
            }
            if key_code == 0x35 && !mods.has_any() {
                let _ = ctx.capture_tx.send(CapturedKeyEvent {
                    key_code,
                    command: false,
                    option: false,
                    control: false,
                    shift: false,
                    fn_key: false,
                    is_modifier_only: false,
                    cancelled: true,
                });
                return true;
            }
            let _ = ctx.capture_tx.send(CapturedKeyEvent {
                key_code,
                command: mods.command,
                option: mods.option,
                control: mods.control,
                shift: mods.shift,
                fn_key: mods.fn_key,
                is_modifier_only: false,
                cancelled: false,
            });
            return true;
        }

        if event_type == K_CG_EVENT_FLAGS_CHANGED {
            if key_code == KEY_CAPS_LOCK {
                let _ = ctx.capture_tx.send(CapturedKeyEvent {
                    key_code,
                    command: mods.command,
                    option: mods.option,
                    control: mods.control,
                    shift: mods.shift,
                    fn_key: mods.fn_key,
                    is_modifier_only: true,
                    cancelled: false,
                });
                return false;
            }
            if let Ok(mut state) = ctx.capture_state.lock() {
                if down {
                    let other_mods = mods.without_own_modifier(key_code);
                    state.pending_mod = Some((key_code, other_mods));
                    state.dirty = false;
                } else if let Some((pending_key, other_mods)) = state.pending_mod {
                    if pending_key == key_code {
                        state.pending_mod = None;
                        if !state.dirty {
                            let _ = ctx.capture_tx.send(CapturedKeyEvent {
                                key_code,
                                command: other_mods.command,
                                option: other_mods.option,
                                control: other_mods.control,
                                shift: other_mods.shift,
                                fn_key: other_mods.fn_key,
                                is_modifier_only: true,
                                cancelled: false,
                            });
                        }
                    } else {
                        state.dirty = true;
                    }
                }
            }
        }
        false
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
        if event_type != K_CG_EVENT_KEY_DOWN
            && event_type != K_CG_EVENT_KEY_UP
            && event_type != K_CG_EVENT_FLAGS_CHANGED
        {
            return event;
        }

        let key_code = CGEventGetIntegerValueField(event, K_CG_KEYBOARD_EVENT_KEYCODE) as u16;
        let flags = CGEventGetFlags(event);

        if event_type == K_CG_EVENT_FLAGS_CHANGED && key_code == KEY_FN {
            ctx.fn_held
                .store((flags & FLAG_SECONDARY_FN) != 0, Ordering::Release);
        }

        let mods = ModifierState {
            shift: (flags & FLAG_SHIFT) != 0,
            control: (flags & FLAG_CONTROL) != 0,
            option: (flags & FLAG_ALTERNATE) != 0,
            command: (flags & FLAG_COMMAND) != 0,
            fn_key: ctx.fn_held.load(Ordering::Acquire),
        };

        let down = match event_type {
            K_CG_EVENT_KEY_DOWN => true,
            K_CG_EVENT_KEY_UP => false,
            _ => match is_modifier_down_from_flags(key_code, flags) {
                Some(state) => state,
                None => return event,
            },
        };

        if ctx.capture_mode.load(Ordering::Acquire) {
            let consume = handle_capture_event(ctx, key_code, event_type, down, mods);
            return if consume && event_type != K_CG_EVENT_FLAGS_CHANGED {
                ptr::null_mut()
            } else {
                event
            };
        }

        if let Ok(mut machine) = ctx.machine.lock() {
            if event_type == K_CG_EVENT_FLAGS_CHANGED && key_code == KEY_CAPS_LOCK {
                let _ = machine.on_key_event(key_code, true, mods, Instant::now());
                let res = machine.on_key_event(key_code, false, mods, Instant::now());
                if let Some((action, _)) = res {
                    if action != "noop" && action != "annotate_key_down" {
                        let _ = ctx.tx.send(HotkeyEvent {
                            action: action.to_string(),
                            timestamp_ms: now_epoch_ms(),
                        });
                    }
                }
                return event;
            }
            if let Some((action, consume)) =
                machine.on_key_event(key_code, down, mods, Instant::now())
            {
                if action != "noop" && action != "annotate_key_down" {
                    let _ = ctx.tx.send(HotkeyEvent {
                        action: action.to_string(),
                        timestamp_ms: now_epoch_ms(),
                    });
                }
                // Never suppress flagsChanged events or macOS modifier tracking desyncs.
                if consume && event_type != K_CG_EVENT_FLAGS_CHANGED {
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
        capture_mode: Arc<AtomicBool>,
        capture_state: Arc<Mutex<CaptureState>>,
        capture_rx: Mutex<Receiver<CapturedKeyEvent>>,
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
        let capture_mode = Arc::new(AtomicBool::new(false));
        let capture_mode_worker = Arc::clone(&capture_mode);
        let capture_state = Arc::new(Mutex::new(CaptureState::default()));
        let capture_state_worker = Arc::clone(&capture_state);
        let (tx, rx) = mpsc::channel();
        let (capture_tx, capture_rx) = mpsc::channel();
        let (ready_tx, ready_rx) = mpsc::sync_channel::<Result<(), String>>(1);

        thread::Builder::new()
            .name("lilka-hotkey-tap".into())
            .spawn(move || {
                let mut ctx = Box::new(TapContext {
                    machine: Arc::clone(&machine_worker),
                    tx: tx.clone(),
                    capture_mode: capture_mode_worker,
                    capture_state: capture_state_worker,
                    capture_tx,
                    fn_held: AtomicBool::new(false),
                    tap_port: ptr::null_mut(),
                });
                let mask = (1u64 << K_CG_EVENT_KEY_DOWN)
                    | (1u64 << K_CG_EVENT_KEY_UP)
                    | (1u64 << K_CG_EVENT_FLAGS_CHANGED);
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
                    if !ctx.capture_mode.load(Ordering::Acquire) {
                        if let Ok(mut m) = machine_worker.lock() {
                            if let Some(action) = m.poll_hold_tick(Instant::now()) {
                                let _ = tx.send(HotkeyEvent {
                                    action: action.to_string(),
                                    timestamp_ms: now_epoch_ms(),
                                });
                            }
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
                capture_mode,
                capture_state,
                capture_rx: Mutex::new(capture_rx),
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

    pub fn set_capture_mode(active: bool) -> Result<(), String> {
        let needs_start = runtime_slot().lock().map(|slot| slot.is_none()).unwrap_or(false);
        if active && needs_start {
            start(HotkeyConfig::default())?;
        }
        if let Ok(slot) = runtime_slot().lock() {
            if let Some(rt) = slot.as_ref() {
                if let Ok(mut state) = rt.capture_state.lock() {
                    state.pending_mod = None;
                    state.dirty = false;
                }
                if let Ok(rx) = rt.capture_rx.lock() {
                    while rx.try_recv().is_ok() {}
                }
                rt.capture_mode.store(active, Ordering::Release);
            }
        }
        Ok(())
    }

    pub fn drain_captured() -> Vec<CapturedKeyEvent> {
        let mut events = Vec::new();
        if let Ok(slot) = runtime_slot().lock() {
            if let Some(rt) = slot.as_ref() {
                if let Ok(rx) = rt.capture_rx.lock() {
                    while let Ok(ev) = rx.try_recv() {
                        events.push(ev);
                    }
                }
            }
        }
        events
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

pub fn set_tap_capture_mode(active: bool) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        macos_tap::set_capture_mode(active)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = active;
        Ok(())
    }
}

pub fn drain_tap_captured_keys() -> Vec<CapturedKeyEvent> {
    #[cfg(target_os = "macos")]
    {
        macos_tap::drain_captured()
    }
    #[cfg(not(target_os = "macos"))]
    {
        Vec::new()
    }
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

    fn single_binding(key_code: u16, trigger: HotkeyTrigger) -> HotkeyBinding {
        HotkeyBinding {
            key_code,
            command: false,
            option: false,
            control: false,
            shift: false,
            fn_key: false,
            trigger,
        }
    }

    #[test]
    fn hold_to_talk_distinguishes_short_tap_from_hold() {
        let mut sm = HotkeyStateMachine::new(HotkeyConfig::default());
        let mods = ModifierState {
            option: true,
            ..Default::default()
        };
        let t0 = Instant::now();
        assert_eq!(sm.on_key_event(0x31, true, mods, t0), Some(("dictation_start", true)));
        assert_eq!(
            sm.on_key_event(0x31, false, mods, t0 + Duration::from_millis(100)),
            Some(("dictation_cancel_short", true))
        );
        assert_eq!(
            sm.on_key_event(0x31, true, mods, t0 + Duration::from_secs(1)),
            Some(("dictation_start", true))
        );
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
        assert_eq!(
            sm.on_key_event(0x35, true, no_mods, t0),
            Some(("annotate_draw_end", true))
        );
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

        assert_eq!(
            sm.on_key_event(0x31, true, ctrl, t0),
            Some(("handoff_toggle", true))
        );
        assert_eq!(
            sm.on_key_event(0x31, false, ctrl, t0 + Duration::from_millis(60)),
            None
        );

        assert_eq!(
            sm.on_key_event(0x31, true, ctrl, t0 + Duration::from_secs(1)),
            Some(("noop", true))
        );
        assert_eq!(sm.poll_hold_tick(t0 + Duration::from_millis(1200)), None);
        assert_eq!(
            sm.poll_hold_tick(t0 + Duration::from_millis(1260)),
            Some("handoff_ptt_start")
        );
        assert_eq!(
            sm.on_key_event(0x31, false, ModifierState::default(), t0 + Duration::from_millis(1600)),
            Some(("handoff_ptt_stop", true))
        );

        assert_eq!(
            sm.on_key_event(0x31, true, ctrl, t0 + Duration::from_secs(2)),
            Some(("noop", true))
        );
        assert_eq!(
            sm.on_key_event(0x31, false, ctrl, t0 + Duration::from_millis(2090)),
            Some(("handoff_toggle", true))
        );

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

        assert_eq!(sm.on_key_event(0x31, true, ctrl, t0), Some(("noop", true)));
        assert_eq!(
            sm.poll_hold_tick(t0 + Duration::from_millis(260)),
            Some("handoff_ptt_start")
        );
        assert_eq!(
            sm.on_key_event(0x35, true, no_mods, t0 + Duration::from_millis(300)),
            Some(("handoff_interrupt_turn", true))
        );

        assert_eq!(
            sm.on_key_event(0x35, true, no_mods, t0 + Duration::from_secs(1)),
            Some(("handoff_interrupt_turn", true))
        );
        assert_eq!(
            sm.on_key_event(0x35, true, no_mods, t0 + Duration::from_millis(1850)),
            Some(("handoff_interrupt_turn", true))
        );
        assert_eq!(
            sm.on_key_event(0x35, true, no_mods, t0 + Duration::from_millis(2200)),
            Some(("handoff_stop", true))
        );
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

        assert_eq!(
            sm.on_key_event(0x31, true, opt, t0),
            Some(("dictation_start", true))
        );
        assert_eq!(
            sm.on_key_event(0x31, false, opt, t0 + Duration::from_millis(400)),
            Some(("dictation_stop", true))
        );

        assert_eq!(
            sm.on_key_event(0x31, true, ctrl, t0 + Duration::from_secs(1)),
            Some(("handoff_toggle", true))
        );
    }

    #[test]
    fn single_unmodified_key_supports_tap_double_tap_and_hold() {
        let mut cfg = HotkeyConfig::default();
        cfg.paste_last = Some(single_binding(0x64, HotkeyTrigger::Tap)); // F8
        cfg.meeting_toggle = Some(single_binding(0x65, HotkeyTrigger::DoubleTap)); // F9
        cfg.handoff_voice = Some(single_binding(0x28, HotkeyTrigger::Hold)); // K
        let mut sm = HotkeyStateMachine::new(cfg);
        let no_mods = ModifierState::default();
        let t0 = Instant::now();

        // Tap F8
        assert_eq!(sm.on_key_event(0x64, true, no_mods, t0), Some(("paste_last", true)));
        assert_eq!(sm.on_key_event(0x64, false, no_mods, t0 + Duration::from_millis(50)), None);

        // Double-tap F9 (single tap does not trigger)
        assert_eq!(sm.on_key_event(0x65, true, no_mods, t0 + Duration::from_secs(1)), None);
        assert_eq!(sm.on_key_event(0x65, false, no_mods, t0 + Duration::from_millis(1060)), None);
        assert_eq!(
            sm.on_key_event(0x65, true, no_mods, t0 + Duration::from_millis(1200)),
            Some(("meeting_toggle", true))
        );

        // Hold K for handoff_voice
        assert_eq!(
            sm.on_key_event(0x28, true, no_mods, t0 + Duration::from_secs(2)),
            Some(("handoff_ptt_start", true))
        );
        assert_eq!(
            sm.on_key_event(0x28, false, no_mods, t0 + Duration::from_millis(2400)),
            Some(("handoff_ptt_stop", true))
        );

        // Escape cancels handoff_voice even when Handoff session started from idle
        assert_eq!(
            sm.on_key_event(0x28, true, no_mods, t0 + Duration::from_secs(3)),
            Some(("handoff_ptt_start", true))
        );
        assert_eq!(
            sm.on_key_event(0x35, true, no_mods, t0 + Duration::from_millis(3100)),
            Some(("handoff_interrupt_turn", true))
        );
    }

    #[test]
    fn standalone_modifier_supports_tap_double_tap_hold_and_ignores_chords() {
        let mut cfg = HotkeyConfig::default();
        cfg.dictation = Some(single_binding(KEY_RIGHT_OPTION, HotkeyTrigger::Hold));
        cfg.handoff = Some(single_binding(KEY_FN, HotkeyTrigger::DoubleTap));
        cfg.paste_last = Some(single_binding(KEY_RIGHT_COMMAND, HotkeyTrigger::Tap));
        let mut sm = HotkeyStateMachine::new(cfg);
        let opt = ModifierState {
            option: true,
            ..Default::default()
        };
        let cmd = ModifierState {
            command: true,
            ..Default::default()
        };
        let fn_mod = ModifierState {
            fn_key: true,
            ..Default::default()
        };
        let t0 = Instant::now();

        // Chord Right Option + C must NOT trigger dictation hold or tap
        assert_eq!(sm.on_key_event(KEY_RIGHT_OPTION, true, opt, t0), None);
        assert_eq!(sm.on_key_event(0x08, true, opt, t0 + Duration::from_millis(50)), None);
        assert_eq!(sm.poll_hold_tick(t0 + Duration::from_millis(400)), None);
        assert_eq!(sm.on_key_event(0x08, false, opt, t0 + Duration::from_millis(450)), None);
        assert_eq!(
            sm.on_key_event(KEY_RIGHT_OPTION, false, ModifierState::default(), t0 + Duration::from_millis(500)),
            None
        );

        // Clean hold Right Option >= 280ms triggers dictation start/stop
        assert_eq!(sm.on_key_event(KEY_RIGHT_OPTION, true, opt, t0 + Duration::from_secs(2)), None);
        assert_eq!(sm.poll_hold_tick(t0 + Duration::from_millis(2200)), None);
        assert_eq!(
            sm.poll_hold_tick(t0 + Duration::from_millis(2300)),
            Some("dictation_start")
        );
        assert_eq!(
            sm.on_key_event(KEY_RIGHT_OPTION, false, ModifierState::default(), t0 + Duration::from_millis(2800)),
            Some(("dictation_stop", false))
        );

        // Double-tap Fn toggles Handoff
        assert_eq!(sm.on_key_event(KEY_FN, true, fn_mod, t0 + Duration::from_secs(4)), None);
        assert_eq!(sm.on_key_event(KEY_FN, false, ModifierState::default(), t0 + Duration::from_millis(4080)), None);
        assert_eq!(sm.on_key_event(KEY_FN, true, fn_mod, t0 + Duration::from_millis(4180)), None);
        assert_eq!(
            sm.on_key_event(KEY_FN, false, ModifierState::default(), t0 + Duration::from_millis(4260)),
            Some(("handoff_toggle", false))
        );

        // Tap Right Command fires paste_last on clean release
        assert_eq!(sm.on_key_event(KEY_RIGHT_COMMAND, true, cmd, t0 + Duration::from_secs(5)), None);
        assert_eq!(
            sm.on_key_event(KEY_RIGHT_COMMAND, false, ModifierState::default(), t0 + Duration::from_millis(5060)),
            Some(("paste_last", false))
        );
    }

    #[test]
    fn modifier_chord_binding_and_handoff_voice_modes_work() {
        let mut cfg = HotkeyConfig::default();
        cfg.paste_last = Some(HotkeyBinding {
            key_code: KEY_RIGHT_OPTION,
            command: false,
            option: false,
            control: true,
            shift: false,
            fn_key: false,
            trigger: HotkeyTrigger::Tap,
        });
        cfg.handoff_voice = Some(single_binding(0x63, HotkeyTrigger::Tap)); // F3
        cfg.annotate = Some(single_binding(0x64, HotkeyTrigger::Hold)); // F8
        let mut sm = HotkeyStateMachine::new(cfg);
        let t0 = Instant::now();

        // Ctrl + Right Option chord matches paste_last
        let ctrl_opt = ModifierState {
            control: true,
            option: true,
            ..Default::default()
        };
        assert_eq!(sm.on_key_event(KEY_RIGHT_OPTION, true, ctrl_opt, t0), None);
        assert_eq!(
            sm.on_key_event(KEY_RIGHT_OPTION, false, ModifierState { control: true, ..Default::default() }, t0 + Duration::from_millis(60)),
            Some(("paste_last", false))
        );

        // handoff_voice Tap emits handoff_ptt_toggle
        assert_eq!(
            sm.on_key_event(0x63, true, ModifierState::default(), t0 + Duration::from_secs(1)),
            Some(("handoff_ptt_toggle", true))
        );

        // handoff_voice DoubleTap
        sm.config.handoff_voice = Some(single_binding(0x63, HotkeyTrigger::DoubleTap));
        assert_eq!(sm.on_key_event(0x63, false, ModifierState::default(), t0 + Duration::from_millis(1050)), None);
        assert_eq!(sm.on_key_event(0x63, true, ModifierState::default(), t0 + Duration::from_secs(2)), None);
        assert_eq!(sm.on_key_event(0x63, false, ModifierState::default(), t0 + Duration::from_millis(2050)), None);
        assert_eq!(
            sm.on_key_event(0x63, true, ModifierState::default(), t0 + Duration::from_millis(2180)),
            Some(("handoff_ptt_toggle", true))
        );

        // annotate Hold starts on threshold and stops on release
        assert_eq!(
            sm.on_key_event(0x64, true, ModifierState::default(), t0 + Duration::from_secs(3)),
            Some(("annotate_key_down", true))
        );
        assert_eq!(sm.poll_hold_tick(t0 + Duration::from_millis(3200)), None);
        assert_eq!(
            sm.poll_hold_tick(t0 + Duration::from_millis(3300)),
            Some("annotate_start")
        );
        assert_eq!(
            sm.on_key_event(0x64, false, ModifierState::default(), t0 + Duration::from_millis(3600)),
            Some(("annotate_stop", true))
        );

        // meeting_toggle Hold fires once after threshold
        sm.config.meeting_toggle = Some(single_binding(0x62, HotkeyTrigger::Hold)); // F7
        assert_eq!(
            sm.on_key_event(0x62, true, ModifierState::default(), t0 + Duration::from_secs(4)),
            Some(("noop", true))
        );
        assert_eq!(
            sm.poll_hold_tick(t0 + Duration::from_millis(4280)),
            Some("meeting_toggle")
        );
        assert_eq!(sm.poll_hold_tick(t0 + Duration::from_millis(4500)), None);
    }

    #[test]
    fn handoff_voice_standalone_modifier_hold_triggers_after_threshold() {
        let mut cfg = HotkeyConfig::default();
        cfg.handoff_voice = Some(single_binding(KEY_FN, HotkeyTrigger::Hold));
        let mut sm = HotkeyStateMachine::new(cfg);
        let fn_mod = ModifierState {
            fn_key: true,
            ..Default::default()
        };
        let t0 = Instant::now();

        assert_eq!(sm.on_key_event(KEY_FN, true, fn_mod, t0), None);
        assert_eq!(sm.poll_hold_tick(t0 + Duration::from_millis(180)), None);
        assert_eq!(
            sm.poll_hold_tick(t0 + Duration::from_millis(260)),
            Some("handoff_ptt_start")
        );
        assert_eq!(
            sm.on_key_event(KEY_FN, false, ModifierState::default(), t0 + Duration::from_millis(900)),
            Some(("handoff_ptt_stop", false))
        );
    }
}
