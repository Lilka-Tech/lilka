//! macOS coordinate/keyboard actuation via public Quartz Event Services.
//!
//! Events are posted to a specific PID with `CGEventPostToPid`, so they reach
//! the target app's event loop WITHOUT being injected into the global HID
//! stream — the user's physical pointer never warps. This is the public-API
//! path; apps that filter synthesized per-pid events (Chromium/Electron/canvas)
//! are handled by the TS fallback, not here.
//!
//! Task 4 adds AX actuation in this same module.

use core_graphics::event::{
    CGEvent, CGEventFlags, CGEventType, CGMouseButton, EventField,
};
use core_graphics::event_source::{CGEventSource, CGEventSourceStateID};
use core_graphics::geometry::CGPoint;
use napi_derive::napi;

/// Mouse button selector accepted from the TS layer.
fn cg_button(button: &str) -> CGMouseButton {
    match button {
        "right" => CGMouseButton::Right,
        "middle" => CGMouseButton::Center,
        _ => CGMouseButton::Left,
    }
}

fn down_up_types(button: &str) -> (CGEventType, CGEventType) {
    match button {
        "right" => (CGEventType::RightMouseDown, CGEventType::RightMouseUp),
        "middle" => (CGEventType::OtherMouseDown, CGEventType::OtherMouseUp),
        _ => (CGEventType::LeftMouseDown, CGEventType::LeftMouseUp),
    }
}

fn new_source() -> Result<CGEventSource, String> {
    // HIDSystemState makes the event look like it originated from the HID layer
    // (best acceptance across AppKit apps) while still being routed per-pid.
    CGEventSource::new(CGEventSourceStateID::HIDSystemState)
        .map_err(|_| "Failed to create CGEventSource (Accessibility permission may be missing)".to_string())
}

/// Post a click (down+up, N times) to `pid` at a screen coordinate, without
/// warping the global cursor. Returns Ok(()) or a structured error string.
#[napi(catch_unwind)]
pub fn post_click_to_pid(pid: i32, x: f64, y: f64, button: String, click_count: u32) -> napi::Result<()> {
    post_click_impl(pid, x, y, &button, click_count.max(1)).map_err(napi::Error::from_reason)
}

fn post_click_impl(pid: i32, x: f64, y: f64, button: &str, click_count: u32) -> Result<(), String> {
    let point = CGPoint::new(x, y);
    let cg_btn = cg_button(button);
    let (down, up) = down_up_types(button);

    for n in 1..=click_count {
        // Down
        let source = new_source()?;
        let ev = CGEvent::new_mouse_event(source, down, point, cg_btn)
            .map_err(|_| "Failed to create mouse-down event".to_string())?;
        // Click state carries single/double/triple so the app treats repeated
        // posts as one gesture rather than N independent clicks.
        ev.set_integer_value_field(EventField::MOUSE_EVENT_CLICK_STATE, n as i64);
        ev.post_to_pid(pid);

        // Up
        let source = new_source()?;
        let ev = CGEvent::new_mouse_event(source, up, point, cg_btn)
            .map_err(|_| "Failed to create mouse-up event".to_string())?;
        ev.set_integer_value_field(EventField::MOUSE_EVENT_CLICK_STATE, n as i64);
        ev.post_to_pid(pid);
    }
    Ok(())
}

/// Post a mouse-move (no buttons) to `pid` at a screen coordinate. Does not warp
/// the global cursor. Rarely useful for background apps, exposed for parity.
#[napi(catch_unwind)]
pub fn post_move_to_pid(pid: i32, x: f64, y: f64) -> napi::Result<()> {
    let source = new_source().map_err(napi::Error::from_reason)?;
    let ev = CGEvent::new_mouse_event(source, CGEventType::MouseMoved, CGPoint::new(x, y), CGMouseButton::Left)
        .map_err(|_| napi::Error::from_reason("Failed to create mouse-move event"))?;
    ev.post_to_pid(pid);
    Ok(())
}

/// Post a drag (down at start, drag-move to end, up at end) to `pid` without
/// warping the global cursor.
#[napi(catch_unwind)]
pub fn post_drag_to_pid(pid: i32, start_x: f64, start_y: f64, end_x: f64, end_y: f64, button: String) -> napi::Result<()> {
    post_drag_impl(pid, start_x, start_y, end_x, end_y, &button).map_err(napi::Error::from_reason)
}

fn post_drag_impl(pid: i32, sx: f64, sy: f64, ex: f64, ey: f64, button: &str) -> Result<(), String> {
    let cg_btn = cg_button(button);
    let (down, up) = down_up_types(button);
    let drag = match button {
        "right" => CGEventType::RightMouseDragged,
        "middle" => CGEventType::OtherMouseDragged,
        _ => CGEventType::LeftMouseDragged,
    };

    let start = CGPoint::new(sx, sy);
    let end = CGPoint::new(ex, ey);

    let ev = CGEvent::new_mouse_event(new_source()?, down, start, cg_btn).map_err(|_| "down event".to_string())?;
    ev.post_to_pid(pid);
    let ev = CGEvent::new_mouse_event(new_source()?, drag, end, cg_btn).map_err(|_| "drag event".to_string())?;
    ev.post_to_pid(pid);
    let ev = CGEvent::new_mouse_event(new_source()?, up, end, cg_btn).map_err(|_| "up event".to_string())?;
    ev.post_to_pid(pid);
    Ok(())
}

/// Post a key press (down+up) with modifiers to `pid`. `key` is a layout-neutral
/// name (see `keycode_for`). Returns a structured error for unknown keys so the
/// TS layer can fall back.
#[napi(catch_unwind)]
pub fn post_key_to_pid(pid: i32, key: String, modifiers: Vec<String>) -> napi::Result<()> {
    post_key_impl(pid, &key, &modifiers).map_err(napi::Error::from_reason)
}

fn post_key_impl(pid: i32, key: &str, modifiers: &[String]) -> Result<(), String> {
    let keycode = keycode_for(key).ok_or_else(|| format!("Unmapped key: {key}"))?;
    let flags = flags_for(modifiers);

    let down = CGEvent::new_keyboard_event(new_source()?, keycode, true).map_err(|_| "key-down event".to_string())?;
    down.set_flags(flags);
    down.post_to_pid(pid);

    let up = CGEvent::new_keyboard_event(new_source()?, keycode, false).map_err(|_| "key-up event".to_string())?;
    up.set_flags(flags);
    up.post_to_pid(pid);
    Ok(())
}

/// Type a UTF-8 string into `pid` by posting per-character keyboard events with
/// a Unicode payload, so it works regardless of the US keycode map for the
/// character. Uppercase/symbol shifting is handled by the OS via the unicode
/// string attached to the event.
#[napi(catch_unwind)]
pub fn post_text_to_pid(pid: i32, text: String) -> napi::Result<()> {
    for ch in text.chars() {
        let s = ch.to_string();
        // keycode 0 with a unicode string makes CGEvent emit the character,
        // independent of the physical US keycode map (handles symbols/accents).
        let down = CGEvent::new_keyboard_event(new_source().map_err(napi::Error::from_reason)?, 0, true)
            .map_err(|_| napi::Error::from_reason("key-down event"))?;
        down.set_string(&s);
        down.post_to_pid(pid);
        let up = CGEvent::new_keyboard_event(new_source().map_err(napi::Error::from_reason)?, 0, false)
            .map_err(|_| napi::Error::from_reason("key-up event"))?;
        up.set_string(&s);
        up.post_to_pid(pid);
    }
    Ok(())
}

/// Combine modifier names into CGEventFlags.
fn flags_for(modifiers: &[String]) -> CGEventFlags {
    let mut flags = CGEventFlags::CGEventFlagNull;
    for m in modifiers {
        match m.as_str() {
            "command" | "cmd" | "meta" => flags |= CGEventFlags::CGEventFlagCommand,
            "control" | "ctrl" => flags |= CGEventFlags::CGEventFlagControl,
            "alt" | "option" => flags |= CGEventFlags::CGEventFlagAlternate,
            "shift" => flags |= CGEventFlags::CGEventFlagShift,
            _ => {}
        }
    }
    flags
}

/// Map a layout-neutral key name to a US-ANSI CGKeyCode. Named/special keys are
/// exhaustive; a-z and 0-9 cover the common typing keys. Unknown names return
/// None so the caller can fall back. Kept as a plain function so it is unit
/// testable and its coverage is inspectable via `mapped_key_names`.
pub fn keycode_for(key: &str) -> Option<u16> {
    let k = key.to_ascii_lowercase();
    let code: u16 = match k.as_str() {
        // Letters (US ANSI virtual keycodes).
        "a" => 0x00, "s" => 0x01, "d" => 0x02, "f" => 0x03, "h" => 0x04, "g" => 0x05,
        "z" => 0x06, "x" => 0x07, "c" => 0x08, "v" => 0x09, "b" => 0x0B, "q" => 0x0C,
        "w" => 0x0D, "e" => 0x0E, "r" => 0x0F, "y" => 0x10, "t" => 0x11, "o" => 0x1F,
        "u" => 0x20, "i" => 0x22, "p" => 0x23, "l" => 0x25, "j" => 0x26, "k" => 0x28,
        "n" => 0x2D, "m" => 0x2E,
        // Digits.
        "1" => 0x12, "2" => 0x13, "3" => 0x14, "4" => 0x15, "5" => 0x17, "6" => 0x16,
        "7" => 0x1A, "8" => 0x1C, "9" => 0x19, "0" => 0x1D,
        // Editing / navigation / special.
        "return" | "enter" => 0x24,
        "tab" => 0x30,
        "space" => 0x31,
        "backspace" | "delete" => 0x33,
        "escape" | "esc" => 0x35,
        "forwarddelete" => 0x75,
        "left" => 0x7B,
        "right" => 0x7C,
        "down" => 0x7D,
        "up" => 0x7E,
        "home" => 0x73,
        "end" => 0x77,
        "pageup" => 0x74,
        "pagedown" => 0x79,
        // Function keys.
        "f1" => 0x7A, "f2" => 0x78, "f3" => 0x63, "f4" => 0x76, "f5" => 0x60,
        "f6" => 0x61, "f7" => 0x62, "f8" => 0x64, "f9" => 0x65, "f10" => 0x6D,
        "f11" => 0x67, "f12" => 0x6F,
        _ => return None,
    };
    Some(code)
}

/// Names accepted by `keycode_for`, exposed so a TS test can assert the mapping
/// covers the harness's documented key set without a Mac in the loop.
#[napi(catch_unwind)]
pub fn mapped_key_names() -> Vec<String> {
    [
        "a","b","c","d","e","f","g","h","i","j","k","l","m","n","o","p","q","r","s","t","u","v","w","x","y","z",
        "0","1","2","3","4","5","6","7","8","9",
        "return","enter","tab","space","backspace","delete","escape","esc","forwarddelete",
        "left","right","down","up","home","end","pageup","pagedown",
        "f1","f2","f3","f4","f5","f6","f7","f8","f9","f10","f11","f12",
    ]
    .iter()
    .map(|s| (*s).to_string())
    .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_letters_digits_and_specials() {
        assert_eq!(keycode_for("a"), Some(0x00));
        assert_eq!(keycode_for("A"), Some(0x00)); // case-insensitive
        assert_eq!(keycode_for("0"), Some(0x1D));
        assert_eq!(keycode_for("enter"), Some(0x24));
        assert_eq!(keycode_for("return"), Some(0x24));
        assert_eq!(keycode_for("escape"), Some(0x35));
        assert_eq!(keycode_for("f12"), Some(0x6F));
        assert_eq!(keycode_for("up"), Some(0x7E));
    }

    #[test]
    fn unknown_keys_return_none() {
        assert_eq!(keycode_for("f13"), None);
        assert_eq!(keycode_for("hyper"), None);
        assert_eq!(keycode_for(""), None);
    }

    #[test]
    fn every_advertised_name_maps() {
        for name in mapped_key_names() {
            assert!(keycode_for(&name).is_some(), "unmapped advertised key: {name}");
        }
    }

    #[test]
    fn flags_combine_modifiers() {
        let f = flags_for(&["command".to_string(), "shift".to_string()]);
        assert!(f.contains(CGEventFlags::CGEventFlagCommand));
        assert!(f.contains(CGEventFlags::CGEventFlagShift));
        assert!(!f.contains(CGEventFlags::CGEventFlagControl));
    }
}
