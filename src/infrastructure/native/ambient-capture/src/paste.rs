//! macOS clipboard-safe paste and active-app context helpers.
//! Adapted from anomalyco/hex `src/paste/macos.rs` (MIT License, Copyright (c) 2026 Christopher Langton).

use serde::Serialize;

const REMOTE_DESKTOP_CLIENTS: &[&str] = &[
    "com.microsoft.rdc.macos",
    "com.microsoft.windowsapp",
    "com.apple.ScreenSharing",
];

const FILE_PROMISE_FLAVORS: &[&str] = &[
    "com.apple.pasteboard.promised-file-url",
    "com.apple.pasteboard.promised-file-content-type",
    "com.apple.pasteboard.promised-suggested-file-name",
    "com.apple.NSFilePromiseItemMetaData",
];

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveAppContext {
    pub bundle_id: String,
    pub app_name: String,
    pub pid: i32,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PasteResult {
    pub strategy: String,
    pub clipboard_restored: bool,
    pub target_bundle_id: String,
}

pub fn should_skip_clipboard_flavor(flavor: &str) -> bool {
    FILE_PROMISE_FLAVORS.contains(&flavor) || flavor.contains("promised-file")
}

pub fn is_remote_desktop_bundle(bundle_id: &str) -> bool {
    REMOTE_DESKTOP_CLIENTS.contains(&bundle_id)
}

#[cfg(target_os = "macos")]
mod macos_paste {
    use super::*;
    use core_graphics::event::{CGEvent, CGEventFlags, CGEventTapLocation};
    use core_graphics::event_source::{CGEventSource, CGEventSourceStateID};
    use objc2::rc::Retained;
    use objc2::runtime::ProtocolObject;
    use objc2_app_kit::{NSPasteboard, NSPasteboardItem, NSPasteboardTypeString, NSPasteboardWriting, NSWorkspace};
    use objc2_foundation::{NSArray, NSData, NSString};
    use std::thread;
    use std::time::Duration;

    const V_KEYCODE: u16 = 0x09;

    struct SnapshotFlavor {
        uti: String,
        bytes: Vec<u8>,
    }

    struct ClipboardSnapshot {
        items: Vec<Vec<SnapshotFlavor>>,
    }

    pub fn active_app_context() -> Option<ActiveAppContext> {
        objc2::rc::autoreleasepool(|_| {
            let workspace = NSWorkspace::sharedWorkspace();
            let app = workspace.frontmostApplication()?;
            let bundle_id = app
                .bundleIdentifier()
                .map(|s| s.to_string())
                .unwrap_or_default();
            let app_name = app
                .localizedName()
                .map(|s| s.to_string())
                .unwrap_or_default();
            let pid = app.processIdentifier();
            Some(ActiveAppContext {
                bundle_id,
                app_name,
                pid,
            })
        })
    }

    fn capture_clipboard(pb: &NSPasteboard) -> ClipboardSnapshot {
        let mut items_out = Vec::new();
        let Some(items) = pb.pasteboardItems() else {
            return ClipboardSnapshot { items: items_out };
        };
        for item in items.iter() {
            let mut flavors_out = Vec::new();
            let types = item.types();
            for uti in types.iter() {
                let uti_str = uti.to_string();
                if should_skip_clipboard_flavor(&uti_str) {
                    continue;
                }
                if let Some(data) = item.dataForType(&uti) {
                    let bytes = unsafe { data.as_bytes_unchecked() }.to_vec();
                    flavors_out.push(SnapshotFlavor { uti: uti_str, bytes });
                }
            }
            if !flavors_out.is_empty() {
                items_out.push(flavors_out);
            }
        }
        ClipboardSnapshot { items: items_out }
    }

    fn restore_clipboard(pb: &NSPasteboard, snapshot: &ClipboardSnapshot) {
        pb.clearContents();
        if snapshot.items.is_empty() {
            return;
        }
        let mut objs: Vec<Retained<ProtocolObject<dyn NSPasteboardWriting>>> = Vec::new();
        for item_flavors in &snapshot.items {
            let item = NSPasteboardItem::new();
            let mut wrote_any = false;
            for flavor in item_flavors {
                let data = NSData::with_bytes(&flavor.bytes);
                let uti = NSString::from_str(&flavor.uti);
                if item.setData_forType(&data, &uti) {
                    wrote_any = true;
                }
            }
            if wrote_any {
                objs.push(ProtocolObject::from_retained(item));
            }
        }
        if !objs.is_empty() {
            let array = NSArray::from_retained_slice(&objs);
            let _ = pb.writeObjects(&array);
        }
    }

    pub fn copy_text(text: &str) -> Result<(), String> {
        objc2::rc::autoreleasepool(|_| {
            let pb = NSPasteboard::generalPasteboard();
            pb.clearContents();
            let ns_text = NSString::from_str(text);
            let ok = pb.setString_forType(&ns_text, unsafe { NSPasteboardTypeString });
            if ok {
                Ok(())
            } else {
                Err("Failed to write string to NSPasteboard".to_string())
            }
        })
    }

    fn post_cmd_v() -> Result<(), String> {
        // Use a Private event source so lingering physical modifiers (e.g. Option from ⌥ Space)
        // never contaminate the synthetic Cmd+V chord.
        let src = CGEventSource::new(CGEventSourceStateID::Private)
            .map_err(|_| "Failed to create CGEventSource (check Accessibility permission)".to_string())?;
        let down = CGEvent::new_keyboard_event(src.clone(), V_KEYCODE, true)
            .map_err(|_| "Failed to create Cmd+V key-down".to_string())?;
        down.set_flags(CGEventFlags::CGEventFlagCommand);
        down.post(CGEventTapLocation::HID);

        thread::sleep(Duration::from_millis(8));

        let up = CGEvent::new_keyboard_event(src, V_KEYCODE, false)
            .map_err(|_| "Failed to create Cmd+V key-up".to_string())?;
        up.set_flags(CGEventFlags::CGEventFlagCommand);
        up.post(CGEventTapLocation::HID);
        Ok(())
    }

    fn type_text_paced(text: &str, delay_ms: u64) -> Result<(), String> {
        for ch in text.chars() {
            let src = CGEventSource::new(CGEventSourceStateID::Private)
                .map_err(|_| "Failed to create CGEventSource".to_string())?;
            let s = ch.to_string();
            let down = CGEvent::new_keyboard_event(src.clone(), 0, true)
                .map_err(|_| "Failed to create unicode key-down".to_string())?;
            down.set_string(&s);
            down.post(CGEventTapLocation::HID);
            let up = CGEvent::new_keyboard_event(src, 0, false)
                .map_err(|_| "Failed to create unicode key-up".to_string())?;
            up.set_string(&s);
            up.post(CGEventTapLocation::HID);
            if delay_ms > 0 {
                thread::sleep(Duration::from_millis(delay_ms));
            }
        }
        Ok(())
    }

    pub fn paste_text_at_cursor(text: &str, preserve_clipboard: bool) -> Result<PasteResult, String> {
        if !crate::permissions::check_permissions().accessibility {
            let _ = copy_text(text);
            return Err("Accessibility permission required for automatic paste".to_string());
        }

        let ctx = active_app_context();
        let target_bundle_id = ctx.as_ref().map(|c| c.bundle_id.clone()).unwrap_or_default();

        if is_remote_desktop_bundle(&target_bundle_id) {
            let owned = text.to_string();
            thread::spawn(move || {
                thread::sleep(Duration::from_millis(20));
                let _ = type_text_paced(&owned, 6);
            });
            return Ok(PasteResult {
                strategy: "paced_typing".to_string(),
                clipboard_restored: false,
                target_bundle_id,
            });
        }

        let (snapshot, expected_change_count) = objc2::rc::autoreleasepool(|_| {
            let pb = NSPasteboard::generalPasteboard();
            let snap = if preserve_clipboard {
                Some(capture_clipboard(&pb))
            } else {
                None
            };

            pb.clearContents();
            let ns_text = NSString::from_str(text);
            if !pb.setString_forType(&ns_text, unsafe { NSPasteboardTypeString }) {
                return Err("Failed to set pasteboard string".to_string());
            }
            Ok((snap, pb.changeCount()))
        })?;

        // Dispatch Cmd+V and optional clipboard restoration asynchronously so we NEVER block
        // the caller's Main RunLoop (e.g. Electron pasting into itself) before Cmd+V is processed.
        let will_restore = snapshot.is_some();
        thread::spawn(move || {
            thread::sleep(Duration::from_millis(20));
            if post_cmd_v().is_err() {
                return;
            }
            if let Some(snap) = snapshot {
                thread::sleep(Duration::from_millis(450));
                objc2::rc::autoreleasepool(|_| {
                    let pb = NSPasteboard::generalPasteboard();
                    if pb.changeCount() == expected_change_count {
                        restore_clipboard(&pb, &snap);
                    }
                });
            }
        });

        Ok(PasteResult {
            strategy: "cmd_v".to_string(),
            clipboard_restored: will_restore,
            target_bundle_id,
        })
    }
}

pub fn read_active_app_context() -> Option<ActiveAppContext> {
    #[cfg(target_os = "macos")]
    {
        macos_paste::active_app_context()
    }
    #[cfg(not(target_os = "macos"))]
    {
        None
    }
}

pub fn copy_text_to_clipboard(text: &str) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        macos_paste::copy_text(text)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = text;
        Err("Clipboard copy is only supported on macOS.".to_string())
    }
}

pub fn paste_text_at_cursor(text: &str, preserve_clipboard: bool) -> Result<PasteResult, String> {
    #[cfg(target_os = "macos")]
    {
        macos_paste::paste_text_at_cursor(text, preserve_clipboard)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (text, preserve_clipboard);
        Err("Cursor paste is only supported on macOS.".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn skips_file_promise_flavors_and_detects_remote_desktop() {
        assert!(should_skip_clipboard_flavor("com.apple.pasteboard.promised-file-url"));
        assert!(should_skip_clipboard_flavor("com.apple.NSFilePromiseItemMetaData"));
        assert!(!should_skip_clipboard_flavor("public.utf8-plain-text"));
        assert!(is_remote_desktop_bundle("com.microsoft.windowsapp"));
        assert!(is_remote_desktop_bundle("com.apple.ScreenSharing"));
        assert!(!is_remote_desktop_bundle("com.apple.Terminal"));
    }
}
