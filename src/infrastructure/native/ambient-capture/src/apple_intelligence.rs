//! On-device Apple Intelligence bridge and 5-second warmth prewarm loop.
//! Adapted from anomalyco/hex (MIT License, Copyright (c) 2026 Christopher Langton).

use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Mutex, OnceLock};
use std::thread::{self, Thread};
use std::time::{Duration, Instant};

use serde::Serialize;

const PREWARM_INTERVAL: Duration = Duration::from_secs(5);

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppleIntelligenceStatus {
    pub available: bool,
    pub code: &'static str,
    pub reason: &'static str,
}

#[cfg(all(target_os = "macos", lilka_apple_intelligence))]
mod ffi {
    use std::ffi::c_char;

    extern "C" {
        pub fn lilka_ai_availability() -> i32;
        pub fn lilka_ai_clean_text(
            instructions: *const c_char,
            prompt: *const c_char,
            temperature: f64,
            timeout_ms: u64,
            error_output: *mut *mut c_char,
        ) -> *mut c_char;
        pub fn lilka_ai_prewarm(instructions: *const c_char);
        pub fn lilka_ai_free_string(ptr: *mut c_char);
    }
}

pub fn availability() -> AppleIntelligenceStatus {
    #[cfg(all(target_os = "macos", lilka_apple_intelligence))]
    {
        let code = unsafe { ffi::lilka_ai_availability() };
        match code {
            0 => AppleIntelligenceStatus {
                available: true,
                code: "available",
                reason: "Apple Intelligence is available on this Mac.",
            },
            1 => AppleIntelligenceStatus {
                available: false,
                code: "device_not_eligible",
                reason: "This Mac does not support Apple Intelligence.",
            },
            2 => AppleIntelligenceStatus {
                available: false,
                code: "not_enabled",
                reason: "Apple Intelligence is disabled in System Settings.",
            },
            3 => AppleIntelligenceStatus {
                available: false,
                code: "model_not_ready",
                reason: "Apple Intelligence on-device model is still downloading or preparing.",
            },
            4 => AppleIntelligenceStatus {
                available: false,
                code: "unsupported_macos",
                reason: "Apple Intelligence requires macOS 26 or later.",
            },
            _ => AppleIntelligenceStatus {
                available: false,
                code: "unknown",
                reason: "Apple Intelligence is currently unavailable.",
            },
        }
    }
    #[cfg(not(all(target_os = "macos", lilka_apple_intelligence)))]
    {
        AppleIntelligenceStatus {
            available: false,
            code: "unsupported_macos",
            reason: "Apple Intelligence requires macOS 26 or later.",
        }
    }
}

pub fn clean_text(instructions: &str, prompt: &str, temperature: f64, timeout_ms: u64) -> Result<String, String> {
    #[cfg(all(target_os = "macos", lilka_apple_intelligence))]
    {
        use std::ffi::{CStr, CString};
        use std::ptr;

        let c_inst = CString::new(instructions).map_err(|_| "instructions contain NUL byte".to_string())?;
        let c_prompt = CString::new(prompt).map_err(|_| "prompt contains NUL byte".to_string())?;
        let mut err_ptr: *mut std::ffi::c_char = ptr::null_mut();

        let out_ptr = unsafe {
            ffi::lilka_ai_clean_text(
                c_inst.as_ptr(),
                c_prompt.as_ptr(),
                temperature,
                timeout_ms.max(200),
                &mut err_ptr,
            )
        };

        if out_ptr.is_null() {
            let message = if err_ptr.is_null() {
                "Apple Intelligence cleanup failed.".to_string()
            } else {
                let text = unsafe { CStr::from_ptr(err_ptr) }
                    .to_string_lossy()
                    .into_owned();
                unsafe { ffi::lilka_ai_free_string(err_ptr) };
                text
            };
            return Err(message);
        }

        let json_str = unsafe { CStr::from_ptr(out_ptr) }
            .to_string_lossy()
            .into_owned();
        unsafe { ffi::lilka_ai_free_string(out_ptr) };
        if !err_ptr.is_null() {
            unsafe { ffi::lilka_ai_free_string(err_ptr) };
        }

        let parsed: serde_json::Value =
            serde_json::from_str(&json_str).map_err(|e| format!("invalid bridge JSON: {e}"))?;
        parsed
            .get("text")
            .and_then(|v| v.as_str())
            .map(str::to_owned)
            .ok_or_else(|| "missing text field in Apple Intelligence response".to_string())
    }
    #[cfg(not(all(target_os = "macos", lilka_apple_intelligence)))]
    {
        let _ = (instructions, prompt, temperature, timeout_ms);
        Err("Apple Intelligence requires macOS 26 or later.".to_string())
    }
}

pub fn prewarm_once(instructions: &str) {
    #[cfg(all(target_os = "macos", lilka_apple_intelligence))]
    {
        if !availability().available {
            return;
        }
        if let Ok(c_inst) = std::ffi::CString::new(instructions) {
            unsafe { ffi::lilka_ai_prewarm(c_inst.as_ptr()) };
        }
    }
    #[cfg(not(all(target_os = "macos", lilka_apple_intelligence)))]
    {
        let _ = instructions;
    }
}

static WARMTH_HOLDS: AtomicUsize = AtomicUsize::new(0);
static WARMTH_INSTRUCTIONS: OnceLock<Mutex<String>> = OnceLock::new();

fn instructions_store() -> &'static Mutex<String> {
    WARMTH_INSTRUCTIONS.get_or_init(|| Mutex::new(String::new()))
}

fn warmer_thread() -> Option<&'static Thread> {
    static WARMER: OnceLock<Option<Thread>> = OnceLock::new();
    WARMER
        .get_or_init(|| {
            thread::Builder::new()
                .name("lilka-apple-warmth".into())
                .spawn(run_warmer)
                .map(|handle| handle.thread().clone())
                .ok()
        })
        .as_ref()
}

fn run_warmer() {
    loop {
        while WARMTH_HOLDS.load(Ordering::Acquire) == 0 {
            thread::park();
        }
        let instructions = instructions_store()
            .lock()
            .map(|guard| guard.clone())
            .unwrap_or_default();
        if !instructions.is_empty() {
            prewarm_once(&instructions);
        }
        let next = Instant::now() + PREWARM_INTERVAL;
        loop {
            if WARMTH_HOLDS.load(Ordering::Acquire) == 0 {
                break;
            }
            let remaining = next.saturating_duration_since(Instant::now());
            if remaining.is_zero() {
                break;
            }
            thread::park_timeout(remaining);
        }
    }
}

pub fn begin_warmth(instructions: &str) -> usize {
    if let Ok(mut store) = instructions_store().lock() {
        *store = instructions.to_owned();
    }
    let count = WARMTH_HOLDS.fetch_add(1, Ordering::AcqRel) + 1;
    if let Some(worker) = warmer_thread() {
        worker.unpark();
    }
    count
}

pub fn end_warmth() -> usize {
    let prev = WARMTH_HOLDS.load(Ordering::Acquire);
    if prev == 0 {
        return 0;
    }
    WARMTH_HOLDS
        .fetch_update(Ordering::AcqRel, Ordering::Acquire, |v| Some(v.saturating_sub(1)))
        .map(|old| old.saturating_sub(1))
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn warmth_refcount_never_underflows() {
        assert_eq!(end_warmth(), 0);
        let c1 = begin_warmth("clean transcript");
        assert!(c1 >= 1);
        let c2 = end_warmth();
        assert_eq!(c2, c1 - 1);
    }

    #[test]
    fn availability_reports_valid_code() {
        let status = availability();
        assert!(!status.code.is_empty());
        assert!(!status.reason.is_empty());
    }
}
