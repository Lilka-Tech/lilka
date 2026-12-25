//! Native macOS ScreenCaptureKit + AVAssetWriter H.264 screen recorder.
//! Records directly to `.mp4` without triggering Chromium WebRTC screen sharing.

use serde::Serialize;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenRecordingStopSummary {
    pub frame_count: i32,
}

#[cfg(all(target_os = "macos", lilka_screen_recorder))]
mod ffi {
    use std::ffi::{CStr, CString};
    use std::os::raw::c_char;
    use std::ptr;

    extern "C" {
        fn lilka_screen_rec_start(
            output_path: *const c_char,
            display_id: u32,
            exclude_pid: i32,
            err_out: *mut *mut c_char,
        ) -> i32;
        fn lilka_screen_rec_stop() -> i32;
        fn lilka_screen_rec_free_string(ptr: *mut c_char);
    }

    pub fn start(output_path: &str, display_id: u32, exclude_pid: i32) -> Result<(), String> {
        let c_path = CString::new(output_path).map_err(|_| "Invalid output path".to_string())?;
        let mut err_ptr: *mut c_char = ptr::null_mut();
        let rc = unsafe { lilka_screen_rec_start(c_path.as_ptr(), display_id, exclude_pid, &mut err_ptr) };
        if rc == 0 {
            return Ok(());
        }
        let msg = if !err_ptr.is_null() {
            let s = unsafe { CStr::from_ptr(err_ptr).to_string_lossy().into_owned() };
            unsafe { lilka_screen_rec_free_string(err_ptr) };
            s
        } else {
            format!("ScreenCaptureKit recorder failed with code {rc}")
        };
        Err(msg)
    }

    pub fn stop() -> i32 {
        unsafe { lilka_screen_rec_stop() }
    }
}

pub fn start_screen_recording(
    output_path: &str,
    display_id: u32,
    exclude_pid: i32,
) -> Result<(), String> {
    #[cfg(all(target_os = "macos", lilka_screen_recorder))]
    {
        ffi::start(output_path, display_id, exclude_pid)
    }
    #[cfg(not(all(target_os = "macos", lilka_screen_recorder)))]
    {
        let _ = (output_path, display_id, exclude_pid);
        Err("Native ScreenCaptureKit recorder is unavailable on this platform.".to_string())
    }
}

pub fn stop_screen_recording() -> ScreenRecordingStopSummary {
    #[cfg(all(target_os = "macos", lilka_screen_recorder))]
    {
        ScreenRecordingStopSummary {
            frame_count: ffi::stop(),
        }
    }
    #[cfg(not(all(target_os = "macos", lilka_screen_recorder)))]
    {
        ScreenRecordingStopSummary { frame_count: 0 }
    }
}
