//! Passive CoreAudio process observer (macOS): enumerates apps holding microphone input
//! or playing audio output using CoreAudio process metadata — never opens a microphone.
//! Adapted from anomalyco/hex `src/microphone_activity.rs` (MIT License, Copyright (c) 2026 Christopher Langton).

use serde::Serialize;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioProcessActivity {
    pub pid: i32,
    pub process_object_id: u32,
    pub bundle_id: String,
    pub app_name: String,
    pub is_running_input: bool,
    pub is_running_output: bool,
}

#[cfg(target_os = "macos")]
mod macos_watch {
    use super::*;
    use objc2_app_kit::NSRunningApplication;
    use objc2_core_audio::{
        kAudioHardwarePropertyProcessObjectList, kAudioObjectPropertyElementMain,
        kAudioObjectPropertyScopeGlobal, kAudioObjectSystemObject, kAudioProcessPropertyBundleID,
        kAudioProcessPropertyIsRunningInput, kAudioProcessPropertyIsRunningOutput,
        kAudioProcessPropertyPID, AudioObjectGetPropertyData, AudioObjectGetPropertyDataSize,
        AudioObjectID, AudioObjectPropertyAddress, AudioObjectPropertySelector,
    };
    use objc2_core_foundation::{CFRetained, CFString};
    use std::ffi::c_void;
    use std::mem::size_of;
    use std::ptr::NonNull;

    fn addr(selector: AudioObjectPropertySelector) -> AudioObjectPropertyAddress {
        AudioObjectPropertyAddress {
            mSelector: selector,
            mScope: kAudioObjectPropertyScopeGlobal,
            mElement: kAudioObjectPropertyElementMain,
        }
    }

    fn property_u32(object: AudioObjectID, selector: AudioObjectPropertySelector) -> Option<u32> {
        let address = addr(selector);
        let mut value: u32 = 0;
        let mut size = size_of::<u32>() as u32;
        let status = unsafe {
            AudioObjectGetPropertyData(
                object,
                NonNull::from(&address),
                0,
                std::ptr::null(),
                NonNull::from(&mut size),
                NonNull::from(&mut value).cast::<c_void>(),
            )
        };
        (status == 0).then_some(value)
    }

    fn property_i32(object: AudioObjectID, selector: AudioObjectPropertySelector) -> Option<i32> {
        let address = addr(selector);
        let mut value: i32 = 0;
        let mut size = size_of::<i32>() as u32;
        let status = unsafe {
            AudioObjectGetPropertyData(
                object,
                NonNull::from(&address),
                0,
                std::ptr::null(),
                NonNull::from(&mut size),
                NonNull::from(&mut value).cast::<c_void>(),
            )
        };
        (status == 0).then_some(value)
    }

    fn property_cf_string(
        object: AudioObjectID,
        selector: AudioObjectPropertySelector,
    ) -> Option<String> {
        let address = addr(selector);
        let mut raw: *const CFString = std::ptr::null();
        let mut size = size_of::<*const CFString>() as u32;
        let status = unsafe {
            AudioObjectGetPropertyData(
                object,
                NonNull::from(&address),
                0,
                std::ptr::null(),
                NonNull::from(&mut size),
                NonNull::from(&mut raw).cast::<c_void>(),
            )
        };
        if status != 0 || raw.is_null() {
            return None;
        }
        let retained = unsafe { CFRetained::from_raw(NonNull::new(raw.cast_mut())?) };
        Some(retained.to_string())
    }

    fn process_object_list() -> Vec<AudioObjectID> {
        let address = addr(kAudioHardwarePropertyProcessObjectList);
        let mut size: u32 = 0;
        let status = unsafe {
            AudioObjectGetPropertyDataSize(
                kAudioObjectSystemObject as AudioObjectID,
                NonNull::from(&address),
                0,
                std::ptr::null(),
                NonNull::from(&mut size),
            )
        };
        if status != 0 || size == 0 {
            return Vec::new();
        }
        let count = size as usize / size_of::<AudioObjectID>();
        let mut list = vec![0 as AudioObjectID; count];
        let status = unsafe {
            AudioObjectGetPropertyData(
                kAudioObjectSystemObject as AudioObjectID,
                NonNull::from(&address),
                0,
                std::ptr::null(),
                NonNull::from(&mut size),
                NonNull::new(list.as_mut_ptr().cast::<c_void>()).unwrap(),
            )
        };
        if status != 0 {
            return Vec::new();
        }
        let actual = size as usize / size_of::<AudioObjectID>();
        list.truncate(actual);
        list
    }

    pub fn list_audio_processes() -> Vec<AudioProcessActivity> {
        let own_pid = std::process::id() as i32;
        objc2::rc::autoreleasepool(|_| {
            process_object_list()
                .into_iter()
                .filter_map(|obj| {
                    let pid = property_i32(obj, kAudioProcessPropertyPID)?;
                    if pid <= 0 || pid == own_pid {
                        return None;
                    }
                    let is_running_input =
                        property_u32(obj, kAudioProcessPropertyIsRunningInput).unwrap_or(0) != 0;
                    let is_running_output =
                        property_u32(obj, kAudioProcessPropertyIsRunningOutput).unwrap_or(0) != 0;
                    let mut bundle_id =
                        property_cf_string(obj, kAudioProcessPropertyBundleID).unwrap_or_default();
                    let mut app_name = String::new();
                    if let Some(app) =
                        NSRunningApplication::runningApplicationWithProcessIdentifier(pid)
                    {
                        if bundle_id.is_empty() {
                            if let Some(bid) = app.bundleIdentifier() {
                                bundle_id = bid.to_string();
                            }
                        }
                        if let Some(name) = app.localizedName() {
                            app_name = name.to_string();
                        }
                    }
                    if app_name.is_empty() {
                        app_name = bundle_id.clone();
                    }
                    Some(AudioProcessActivity {
                        pid,
                        process_object_id: obj,
                        bundle_id,
                        app_name,
                        is_running_input,
                        is_running_output,
                    })
                })
                .collect()
        })
    }

    pub fn process_objects_for_bundle_or_pid(
        bundle_id: Option<&str>,
        pid: Option<i32>,
    ) -> Vec<u32> {
        list_audio_processes()
            .into_iter()
            .filter(|entry| {
                if let Some(target_pid) = pid {
                    if entry.pid == target_pid {
                        return true;
                    }
                }
                if let Some(target_bundle) = bundle_id {
                    if bundle_matches_target(&entry.bundle_id, target_bundle) {
                        return true;
                    }
                }
                false
            })
            .map(|entry| entry.process_object_id)
            .collect()
    }
}

pub fn bundle_matches_target(entry_bundle: &str, target_bundle: &str) -> bool {
    let entry = entry_bundle.trim().to_ascii_lowercase();
    let target = target_bundle.trim().to_ascii_lowercase();
    if entry.is_empty() || target.is_empty() {
        return false;
    }
    if entry == target {
        return true;
    }
    if entry.starts_with(&format!("{target}.")) {
        return true;
    }
    if (target == "company.thebrowser.dia" || target == "company.thebrowser.browser")
        && (entry == "company.thebrowser.browser.helper"
            || entry.starts_with("company.thebrowser.browser.helper."))
    {
        return true;
    }
    if target == "com.apple.safari" && entry.starts_with("com.apple.webkit.") {
        return true;
    }
    false
}

pub fn list_audio_processes() -> Vec<AudioProcessActivity> {
    #[cfg(target_os = "macos")]
    {
        macos_watch::list_audio_processes()
    }
    #[cfg(not(target_os = "macos"))]
    {
        Vec::new()
    }
}

#[cfg(target_os = "macos")]
pub fn process_objects_for_target(bundle_id: Option<&str>, pid: Option<i32>) -> Vec<u32> {
    macos_watch::process_objects_for_bundle_or_pid(bundle_id, pid)
}

#[cfg(test)]
mod tests {
    use super::bundle_matches_target;

    #[test]
    fn matches_exact_and_helper_bundles_safely() {
        assert!(bundle_matches_target("us.zoom.xos", "us.zoom.xos"));
        assert!(bundle_matches_target("US.ZOOM.XOS", "us.zoom.xos"));
        assert!(bundle_matches_target(
            "com.google.Chrome.helper.audio",
            "com.google.Chrome"
        ));
        assert!(bundle_matches_target(
            "com.tinyspeck.slackmacgap.helper",
            "com.tinyspeck.slackmacgap"
        ));
        assert!(bundle_matches_target(
            "company.thebrowser.browser.helper",
            "company.thebrowser.dia"
        ));
        assert!(bundle_matches_target(
            "company.thebrowser.browser.helper.renderer",
            "company.thebrowser.Browser"
        ));
        assert!(bundle_matches_target(
            "com.apple.WebKit.GPU",
            "com.apple.Safari"
        ));
        assert!(!bundle_matches_target(
            "com.google.ChromeFake",
            "com.google.Chrome"
        ));
        assert!(!bundle_matches_target("", "com.google.Chrome"));
        assert!(!bundle_matches_target("com.google.Chrome", ""));
    }
}
