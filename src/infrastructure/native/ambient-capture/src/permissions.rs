//! macOS TCC permissions probe & System Settings launcher (public APIs only).

use serde::Serialize;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MacPermissionsStatus {
    pub platform: &'static str,
    pub accessibility: bool,
    pub screen_recording: bool,
    pub microphone: String,
    pub system_audio_supported: bool,
}

#[cfg(target_os = "macos")]
#[link(name = "ApplicationServices", kind = "framework")]
extern "C" {
    fn AXIsProcessTrusted() -> bool;
}

#[cfg(target_os = "macos")]
#[link(name = "CoreGraphics", kind = "framework")]
extern "C" {
    fn CGPreflightScreenCaptureAccess() -> bool;
    fn CGRequestScreenCaptureAccess() -> bool;
}

pub fn check_permissions() -> MacPermissionsStatus {
    #[cfg(target_os = "macos")]
    {
        let accessibility = unsafe { AXIsProcessTrusted() };
        let screen_recording = unsafe { CGPreflightScreenCaptureAccess() };
        MacPermissionsStatus {
            platform: "darwin",
            accessibility,
            screen_recording,
            microphone: "prompt_via_electron".to_string(),
            system_audio_supported: true,
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        MacPermissionsStatus {
            platform: std::env::consts::OS,
            accessibility: false,
            screen_recording: false,
            microphone: "unsupported".to_string(),
            system_audio_supported: false,
        }
    }
}

pub fn request_screen_capture_access() -> bool {
    #[cfg(target_os = "macos")]
    {
        unsafe { CGRequestScreenCaptureAccess() }
    }
    #[cfg(not(target_os = "macos"))]
    {
        false
    }
}

pub fn open_system_settings_pane(kind: &str) -> Result<bool, String> {
    #[cfg(target_os = "macos")]
    {
        let url = match kind {
            "accessibility" => "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility",
            "screen" | "screenRecording" => "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture",
            "microphone" => "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone",
            "systemAudio" | "audio" => "x-apple.systempreferences:com.apple.preference.security?Privacy_AudioCapture",
            "inputMonitoring" => "x-apple.systempreferences:com.apple.preference.security?Privacy_ListenEvent",
            _ => return Err(format!("Unknown macOS privacy pane: {kind}")),
        };
        let status = std::process::Command::new("open")
            .arg(url)
            .status()
            .map_err(|e| format!("Failed to open System Settings: {e}"))?;
        Ok(status.success())
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = kind;
        Ok(false)
    }
}
