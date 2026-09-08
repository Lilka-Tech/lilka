//! Lilka Computer Use native actuation addon (macOS).
//!
//! Exposes PID/AX-targeted input actuation to the Bun server so the harness can
//! operate apps in the background WITHOUT hijacking the user's physical pointer,
//! using only PUBLIC macOS frameworks:
//!   - Accessibility (`AXUIElementPerformAction` / `AXUIElementSetAttributeValue`)
//!   - Quartz Event Services (`CGEventPostToPid`)
//!
//! No private SkyLight SPI is used, so apps that filter synthesized per-pid
//! events (Chromium/Electron/canvas) are handled by the TS layer's fallback to
//! the global robotjs path, not here.
//!
//! Task 2 ships only the load probe (`ping` / `is_available`). Coordinate
//! actuation (Task 3) and AX actuation (Task 4) extend this crate.

use napi_derive::napi;

/// Liveness probe. Returns a short identifier so the TS loader can confirm the
/// addon loaded and matches the expected ABI without performing any actuation.
#[napi(catch_unwind)]
pub fn ping() -> String {
    format!("lilka-computer-use v{}", env!("CARGO_PKG_VERSION"))
}

/// Whether targeted actuation is supported on this platform/build. True only on
/// macOS where the public AX + Quartz frameworks are linked. The TS loader uses
/// this (in addition to a successful load) to decide whether to select the
/// targeted-macos input strategy.
#[napi(catch_unwind)]
pub fn is_available() -> bool {
    cfg!(target_os = "macos")
}

#[cfg(target_os = "macos")]
mod mac_input;
#[cfg(target_os = "macos")]
mod ax;
