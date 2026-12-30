//! Lilka Ambient Capture Native Addon (macOS).
//! Exposes global keyboard event tap, clipboard-safe paste, Apple Intelligence on-device cleanup,
//! lossless microphone capture, passive CoreAudio process observation, isolated CoreAudio Process Tap
//! dual-track capture, signal-level speaker echo suppression, and geometric keyframe/contact-sheet rendering.

mod apple_intelligence;
mod audio_mic;
mod audio_ring;
mod coreaudio_watch;
mod echo;
mod hotkey_tap;
mod human_interrupt;
mod live_screen;
mod paste;
mod permissions;
mod process_tap;
mod screen_recorder;
mod visual_capture;

use napi_derive::napi;
use std::path::Path;

#[napi(catch_unwind)]
pub fn ping() -> String {
    format!("lilka-ambient-native v{}", env!("CARGO_PKG_VERSION"))
}

#[napi(catch_unwind)]
pub fn is_supported() -> bool {
    cfg!(target_os = "macos")
}

// --- Permissions ------------------------------------------------------------

#[napi(catch_unwind)]
pub fn check_permissions_json() -> String {
    serde_json::to_string(&permissions::check_permissions()).unwrap_or_else(|_| "{}".to_string())
}

#[napi(catch_unwind)]
pub fn request_screen_capture_access() -> bool {
    permissions::request_screen_capture_access()
}

#[napi(catch_unwind)]
pub fn open_system_settings_pane(kind: String) -> napi::Result<bool> {
    permissions::open_system_settings_pane(&kind).map_err(napi::Error::from_reason)
}

// --- Apple Intelligence On-Device Cleanup -----------------------------------

#[napi(catch_unwind)]
pub fn apple_intelligence_availability_json() -> String {
    serde_json::to_string(&apple_intelligence::availability()).unwrap_or_else(|_| "{}".to_string())
}

#[napi(catch_unwind)]
pub fn begin_apple_intelligence_warmth(instructions: String) -> u32 {
    apple_intelligence::begin_warmth(&instructions) as u32
}

#[napi(catch_unwind)]
pub fn end_apple_intelligence_warmth() -> u32 {
    apple_intelligence::end_warmth() as u32
}

#[napi(catch_unwind)]
pub fn clean_transcript_apple_intelligence(
    instructions: String,
    text: String,
    temperature: Option<f64>,
    timeout_ms: Option<u32>,
) -> napi::Result<String> {
    apple_intelligence::clean_text(
        &instructions,
        &text,
        temperature.unwrap_or(0.2),
        u64::from(timeout_ms.unwrap_or(2000)),
    )
    .map_err(napi::Error::from_reason)
}

// --- Global Hotkey Tap ------------------------------------------------------

#[napi(catch_unwind)]
pub fn start_hotkey_tap(config_json: String) -> napi::Result<()> {
    let config: hotkey_tap::HotkeyConfig = serde_json::from_str(&config_json)
        .map_err(|e| napi::Error::from_reason(format!("Invalid hotkey config JSON: {e}")))?;
    hotkey_tap::start_tap(config).map_err(napi::Error::from_reason)
}

#[napi(catch_unwind)]
pub fn stop_hotkey_tap() {
    hotkey_tap::stop_tap();
}

#[napi(catch_unwind)]
pub fn update_hotkey_config(config_json: String) -> napi::Result<()> {
    let config: hotkey_tap::HotkeyConfig = serde_json::from_str(&config_json)
        .map_err(|e| napi::Error::from_reason(format!("Invalid hotkey config JSON: {e}")))?;
    hotkey_tap::update_tap_config(config);
    Ok(())
}

#[napi(catch_unwind)]
pub fn set_hotkey_annotate_recording(active: bool) {
    hotkey_tap::set_tap_annotate_recording(active);
}

#[napi(catch_unwind)]
pub fn set_hotkey_annotate_drawing(active: bool) {
    hotkey_tap::set_tap_annotate_drawing(active);
}

#[napi(catch_unwind)]
pub fn set_hotkey_dictation_active(active: bool) {
    hotkey_tap::set_tap_dictation_active(active);
}

#[napi(catch_unwind)]
pub fn set_hotkey_handoff_active(active: bool) {
    hotkey_tap::set_tap_handoff_active(active);
}

#[napi(catch_unwind)]
pub fn set_hotkey_capture_mode(active: bool) -> napi::Result<()> {
    hotkey_tap::set_tap_capture_mode(active).map_err(napi::Error::from_reason)
}

#[napi(catch_unwind)]
pub fn drain_captured_keys_json() -> String {
    serde_json::to_string(&hotkey_tap::drain_tap_captured_keys())
        .unwrap_or_else(|_| "[]".to_string())
}

#[napi(catch_unwind)]
pub fn drain_hotkey_events_json() -> String {
    serde_json::to_string(&hotkey_tap::drain_tap_events()).unwrap_or_else(|_| "[]".to_string())
}

// --- Handoff Passive Mouse Kill-Switch --------------------------------------

#[napi(catch_unwind)]
pub fn start_human_interrupt_watch(ignored_pids: Option<Vec<i32>>) -> napi::Result<()> {
    human_interrupt::start_human_interrupt_watch(ignored_pids.unwrap_or_default())
        .map_err(napi::Error::from_reason)
}

#[napi(catch_unwind)]
pub fn update_human_interrupt_ignored_pids(ignored_pids: Vec<i32>) {
    human_interrupt::update_human_interrupt_ignored_pids(ignored_pids);
}

#[napi(catch_unwind)]
pub fn set_human_interrupt_actuation_window(active: bool) {
    human_interrupt::set_human_interrupt_actuation_window(active);
}

#[napi(catch_unwind)]
pub fn drain_human_interrupts_json() -> String {
    serde_json::to_string(&human_interrupt::drain_human_interrupts())
        .unwrap_or_else(|_| "[]".to_string())
}

#[napi(catch_unwind)]
pub fn stop_human_interrupt_watch() {
    human_interrupt::stop_human_interrupt_watch();
}

// --- Handoff Live Screen Watch (SCStream RAM Ring + Vision OCR) -------------

#[napi(catch_unwind)]
pub fn start_live_screen_watch(
    display_id: Option<u32>,
    exclude_pid: Option<i32>,
) -> napi::Result<()> {
    live_screen::start_live_screen_watch(display_id.unwrap_or(0), exclude_pid.unwrap_or(0))
        .map_err(napi::Error::from_reason)
}

#[napi(catch_unwind)]
pub fn stop_live_screen_watch() {
    live_screen::stop_live_screen_watch();
}

#[napi(catch_unwind)]
pub fn mark_live_scene_baseline() {
    live_screen::mark_live_scene_baseline();
}

#[napi(catch_unwind)]
pub fn poll_live_scene_state_json() -> String {
    serde_json::to_string(&live_screen::poll_live_scene_state())
        .unwrap_or_else(|_| "{}".to_string())
}

#[napi(catch_unwind)]
pub fn grab_live_frame_jpeg_json(
    max_width: Option<u32>,
    quality: Option<u32>,
    crop_norm: Option<Vec<f64>>,
) -> napi::Result<String> {
    let crop = parse_crop_norm(crop_norm)?;
    let frame = live_screen::grab_live_frame_jpeg(
        max_width.unwrap_or(1280),
        quality.unwrap_or(80),
        crop,
    )
    .map_err(napi::Error::from_reason)?;
    serde_json::to_string(&frame).map_err(|e| napi::Error::from_reason(e.to_string()))
}

#[napi(catch_unwind)]
pub fn ocr_live_frame_json(crop_norm: Option<Vec<f64>>) -> napi::Result<String> {
    let crop = parse_crop_norm(crop_norm)?;
    let blocks = live_screen::ocr_live_frame(crop).map_err(napi::Error::from_reason)?;
    serde_json::to_string(&blocks).map_err(|e| napi::Error::from_reason(e.to_string()))
}

fn parse_crop_norm(crop_norm: Option<Vec<f64>>) -> napi::Result<Option<[f32; 4]>> {
    match crop_norm {
        None => Ok(None),
        Some(v) if v.is_empty() => Ok(None),
        Some(v) if v.len() == 4 => Ok(Some([v[0] as f32, v[1] as f32, v[2] as f32, v[3] as f32])),
        Some(v) => Err(napi::Error::from_reason(format!(
            "cropNorm must have 4 elements [x, y, width, height], got {}",
            v.len()
        ))),
    }
}

// --- Clipboard & Cursor Paste -----------------------------------------------

#[napi(catch_unwind)]
pub fn read_active_app_context_json() -> String {
    serde_json::to_string(&paste::read_active_app_context()).unwrap_or_else(|_| "null".to_string())
}

#[napi(catch_unwind)]
pub fn copy_text_to_clipboard(text: String) -> napi::Result<()> {
    paste::copy_text_to_clipboard(&text).map_err(napi::Error::from_reason)
}

#[napi(catch_unwind)]
pub fn paste_text_at_cursor_json(text: String, preserve_clipboard: bool) -> napi::Result<String> {
    let result = paste::paste_text_at_cursor(&text, preserve_clipboard)
        .map_err(napi::Error::from_reason)?;
    serde_json::to_string(&result).map_err(|e| napi::Error::from_reason(e.to_string()))
}

// --- Microphone Capture -----------------------------------------------------

#[napi(catch_unwind)]
pub fn list_audio_inputs_json() -> String {
    serde_json::to_string(&audio_mic::list_audio_inputs()).unwrap_or_else(|_| "[]".to_string())
}

#[napi(catch_unwind)]
pub fn start_mic_capture(output_path: String, device_name: Option<String>) -> napi::Result<()> {
    audio_mic::start_mic_capture(Path::new(&output_path), device_name)
        .map_err(napi::Error::from_reason)
}

#[napi(catch_unwind)]
pub fn stop_mic_capture_json() -> napi::Result<String> {
    let summary = audio_mic::stop_mic_capture().map_err(napi::Error::from_reason)?;
    serde_json::to_string(&summary).map_err(|e| napi::Error::from_reason(e.to_string()))
}

#[napi(catch_unwind)]
pub fn set_mic_muted(muted: bool) {
    audio_mic::set_mic_muted(muted);
}

#[napi(catch_unwind)]
pub fn current_mic_rms() -> f64 {
    f64::from(audio_mic::current_mic_rms())
}

#[napi(catch_unwind)]
pub fn start_mic_vad_stream(
    output_dir: String,
    device_name: Option<String>,
    silence_ms: Option<u32>,
    threshold_rms: Option<f64>,
) -> napi::Result<()> {
    audio_mic::start_mic_vad_stream(
        Path::new(&output_dir),
        device_name,
        u64::from(silence_ms.unwrap_or(audio_mic::DEFAULT_VAD_SILENCE_MS as u32)),
        threshold_rms
            .map(|v| v as f32)
            .unwrap_or(audio_mic::DEFAULT_VAD_THRESHOLD_RMS),
    )
    .map_err(napi::Error::from_reason)
}

#[napi(catch_unwind)]
pub fn drain_mic_vad_events_json() -> String {
    serde_json::to_string(&audio_mic::drain_mic_vad_events())
        .unwrap_or_else(|_| "[]".to_string())
}

#[napi(catch_unwind)]
pub fn set_mic_vad_ducked(ducked: bool) {
    audio_mic::set_mic_vad_ducked(ducked);
}

#[napi(catch_unwind)]
pub fn stop_mic_vad_stream() {
    audio_mic::stop_mic_vad_stream();
}

// --- CoreAudio Passive Process Watch & Isolated Dual-Track Tap --------------

#[napi(catch_unwind)]
pub fn list_audio_processes_json() -> String {
    serde_json::to_string(&coreaudio_watch::list_audio_processes())
        .unwrap_or_else(|_| "[]".to_string())
}

#[napi(catch_unwind)]
pub fn start_dual_track_capture(options_json: String) -> napi::Result<()> {
    let opts: process_tap::ProcessTapOptions = serde_json::from_str(&options_json)
        .map_err(|e| napi::Error::from_reason(format!("Invalid dual-track options: {e}")))?;
    process_tap::start_dual_track_capture(opts).map_err(napi::Error::from_reason)
}

#[napi(catch_unwind)]
pub fn stop_dual_track_capture_json() -> napi::Result<String> {
    let summary = process_tap::stop_dual_track_capture().map_err(napi::Error::from_reason)?;
    serde_json::to_string(&summary).map_err(|e| napi::Error::from_reason(e.to_string()))
}

#[napi(catch_unwind)]
pub fn set_dual_track_controls(paused: Option<bool>, mic_muted: Option<bool>) {
    process_tap::set_dual_track_controls(paused, mic_muted);
}

#[napi(catch_unwind)]
pub fn dual_track_status_json() -> String {
    serde_json::to_string(&process_tap::dual_track_status()).unwrap_or_else(|_| "{}".to_string())
}

#[napi(catch_unwind)]
pub fn start_screen_recording(
    output_path: String,
    display_id: Option<u32>,
    exclude_pid: Option<i32>,
) -> napi::Result<()> {
    screen_recorder::start_screen_recording(
        &output_path,
        display_id.unwrap_or(0),
        exclude_pid.unwrap_or(0),
    )
    .map_err(napi::Error::from_reason)
}

#[napi(catch_unwind)]
pub fn stop_screen_recording_json() -> String {
    serde_json::to_string(&screen_recorder::stop_screen_recording())
        .unwrap_or_else(|_| "{\"frameCount\":0}".to_string())
}

// --- Echo Suppression & Visual Capture Processing ---------------------------

#[napi(catch_unwind)]
pub fn assess_wav_echo_json(
    mic_wav_path: String,
    sys_wav_path: String,
    segments_json: String,
) -> napi::Result<String> {
    let segments: Vec<(u64, u64)> = serde_json::from_str(&segments_json)
        .map_err(|e| napi::Error::from_reason(format!("Invalid segments JSON: {e}")))?;
    let (mic_rate, mic) = read_pcm16_wav(Path::new(&mic_wav_path)).map_err(napi::Error::from_reason)?;
    let (_, sys) = read_pcm16_wav(Path::new(&sys_wav_path)).map_err(napi::Error::from_reason)?;
    let result = echo::assess_microphone_segments(&mic, &sys, mic_rate, &segments);
    serde_json::to_string(&result).map_err(|e| napi::Error::from_reason(e.to_string()))
}

#[napi(catch_unwind)]
pub fn process_capture_visuals_json(request_json: String) -> napi::Result<String> {
    let req: visual_capture::ProcessVisualsRequest = serde_json::from_str(&request_json)
        .map_err(|e| napi::Error::from_reason(format!("Invalid visual request JSON: {e}")))?;
    let res = visual_capture::process_capture_visuals(req).map_err(napi::Error::from_reason)?;
    serde_json::to_string(&res).map_err(|e| napi::Error::from_reason(e.to_string()))
}

fn read_pcm16_wav(path: &Path) -> Result<(u32, Vec<f32>), String> {
    let bytes = std::fs::read(path).map_err(|e| format!("Failed reading WAV {}: {e}", path.display()))?;
    if bytes.len() < 44 || &bytes[0..4] != b"RIFF" || &bytes[8..12] != b"WAVE" {
        return Err("Unsupported WAV header".to_string());
    }
    let sample_rate = u32::from_le_bytes([bytes[24], bytes[25], bytes[26], bytes[27]]);
    // Locate the 'data' chunk robustly
    let mut offset = 12usize;
    while offset + 8 <= bytes.len() {
        let id = &bytes[offset..offset + 4];
        let size = u32::from_le_bytes([
            bytes[offset + 4],
            bytes[offset + 5],
            bytes[offset + 6],
            bytes[offset + 7],
        ]) as usize;
        offset += 8;
        if id == b"data" {
            let end = (offset + size).min(bytes.len());
            let samples: Vec<f32> = bytes[offset..end]
                .chunks_exact(2)
                .map(|c| f32::from(i16::from_le_bytes([c[0], c[1]])) / 32768.0)
                .collect();
            return Ok((sample_rate.max(8000), samples));
        }
        offset = offset.saturating_add(size + (size % 2));
    }
    Err("WAV file missing data chunk".to_string())
}
