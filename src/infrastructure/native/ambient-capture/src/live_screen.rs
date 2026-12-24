//! Live ScreenCaptureKit RAM ring-buffer wrapper, 8x6 block `scene_diff` & settle tracker,
//! on-demand JPEG grab/crop, and Apple Vision OCR bridge for Handoff.

use serde::{Deserialize, Serialize};
use std::sync::{Mutex, OnceLock};

pub const LUMA_W: usize = 64;
pub const LUMA_H: usize = 36;
pub const LUMA_LEN: usize = LUMA_W * LUMA_H;
pub const SETTLE_CHANGE_THRESHOLD: f32 = 0.015;

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DisplayBounds {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveSceneState {
    pub active: bool,
    pub frame_seq: u64,
    pub timestamp_ms: u64,
    pub scene_diff: f32,
    pub settled_ms: u64,
    pub display_bounds: DisplayBounds,
    pub scale_factor: f64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveFrameJpeg {
    pub base64: String,
    pub width: u32,
    pub height: u32,
    pub frame_seq: u64,
    pub timestamp_ms: u64,
    pub display_bounds: DisplayBounds,
    pub scale_factor: f64,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OcrTextBlock {
    pub text: String,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub confidence: f32,
}

/// 8x6 block `scene_diff` over 64x36 grayscale luma thumbnails (matching `visual_capture.rs`).
/// Uses the 4th-highest block difference so isolated cursor motion (1-2 blocks) does not
/// spuriously spike `scene_diff`, while genuine UI transitions register cleanly.
pub fn scene_diff_luma(a: &[u8; LUMA_LEN], b: &[u8; LUMA_LEN]) -> f32 {
    let global = a
        .iter()
        .zip(b.iter())
        .map(|(&x, &y)| (f32::from(x) - f32::from(y)).abs() / 255.0)
        .sum::<f32>()
        / LUMA_LEN as f32;

    let mut top = [0.0f32; 4];
    let (bw, bh) = (LUMA_W / 8, LUMA_H / 6);
    for by in 0..6 {
        for bx in 0..8 {
            let mut sum = 0.0f32;
            for y in by * bh..(by + 1) * bh {
                for x in bx * bw..(bx + 1) * bw {
                    let i = y * LUMA_W + x;
                    sum += (f32::from(a[i]) - f32::from(b[i])).abs() / 255.0;
                }
            }
            let d = sum / (bw * bh) as f32;
            if d > top[3] {
                top[3] = d;
                top.sort_by(|x, y| y.total_cmp(x));
            }
        }
    }
    global.max((top[3] * 1.4).clamp(0.0, 1.0))
}

/// Pure, clock-injectable tracker for baseline scene diff and settle duration.
#[derive(Default)]
pub struct SceneTracker {
    active: bool,
    baseline: Option<[u8; LUMA_LEN]>,
    prev_settled_luma: Option<[u8; LUMA_LEN]>,
    latest_luma: Option<[u8; LUMA_LEN]>,
    last_change_ms: u64,
    frame_seq: u64,
    timestamp_ms: u64,
    scene_diff: f32,
    display_bounds: DisplayBounds,
    scale_factor: f64,
}

impl SceneTracker {
    pub fn reset_active(&mut self, active: bool, now_ms: u64) {
        self.active = active;
        self.baseline = None;
        self.prev_settled_luma = None;
        self.latest_luma = None;
        self.last_change_ms = now_ms;
        self.frame_seq = 0;
        self.timestamp_ms = 0;
        self.scene_diff = 0.0;
        self.display_bounds = DisplayBounds::default();
        self.scale_factor = 1.0;
    }

    pub fn mark_baseline(&mut self, now_ms: u64) {
        if let Some(latest) = self.latest_luma {
            self.baseline = Some(latest);
            self.prev_settled_luma = Some(latest);
            self.last_change_ms = now_ms;
            self.scene_diff = 0.0;
        } else {
            self.baseline = None;
            self.prev_settled_luma = None;
            self.last_change_ms = now_ms;
            self.scene_diff = 0.0;
        }
    }

    pub fn update_frame(
        &mut self,
        frame_seq: u64,
        timestamp_ms: u64,
        display_bounds: DisplayBounds,
        scale_factor: f64,
        luma: &[u8; LUMA_LEN],
        now_ms: u64,
    ) -> LiveSceneState {
        self.display_bounds = display_bounds;
        self.scale_factor = if scale_factor > 0.0 { scale_factor } else { 1.0 };

        let effective_now = now_ms.max(timestamp_ms);

        if self.baseline.is_none() {
            self.baseline = Some(*luma);
            self.prev_settled_luma = Some(*luma);
            self.latest_luma = Some(*luma);
            self.last_change_ms = timestamp_ms;
            self.frame_seq = frame_seq;
            self.timestamp_ms = timestamp_ms;
            self.scene_diff = 0.0;
        } else if frame_seq != self.frame_seq {
            if let Some(prev) = self.prev_settled_luma.as_ref() {
                let step_diff = scene_diff_luma(prev, luma);
                if step_diff >= SETTLE_CHANGE_THRESHOLD {
                    self.last_change_ms = timestamp_ms;
                    self.prev_settled_luma = Some(*luma);
                }
            } else {
                self.prev_settled_luma = Some(*luma);
                self.last_change_ms = timestamp_ms;
            }

            if let Some(base) = self.baseline.as_ref() {
                self.scene_diff = scene_diff_luma(base, luma);
            }
            self.latest_luma = Some(*luma);
            self.frame_seq = frame_seq;
            self.timestamp_ms = timestamp_ms;
        }

        LiveSceneState {
            active: self.active,
            frame_seq: self.frame_seq,
            timestamp_ms: self.timestamp_ms,
            scene_diff: self.scene_diff,
            settled_ms: effective_now.saturating_sub(self.last_change_ms),
            display_bounds: self.display_bounds,
            scale_factor: self.scale_factor,
        }
    }

    pub fn snapshot(&self, now_ms: u64) -> LiveSceneState {
        let settled_ms = if self.active && self.frame_seq > 0 {
            now_ms.max(self.timestamp_ms).saturating_sub(self.last_change_ms)
        } else {
            0
        };
        LiveSceneState {
            active: self.active,
            frame_seq: self.frame_seq,
            timestamp_ms: self.timestamp_ms,
            scene_diff: self.scene_diff,
            settled_ms,
            display_bounds: self.display_bounds,
            scale_factor: if self.scale_factor > 0.0 {
                self.scale_factor
            } else {
                1.0
            },
        }
    }
}

static TRACKER: OnceLock<Mutex<SceneTracker>> = OnceLock::new();

fn tracker() -> &'static Mutex<SceneTracker> {
    TRACKER.get_or_init(|| Mutex::new(SceneTracker::default()))
}

fn now_epoch_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

#[cfg(all(target_os = "macos", lilka_live_screen))]
mod ffi {
    use super::*;
    use std::ffi::CStr;
    use std::os::raw::c_char;
    use std::ptr;

    extern "C" {
        fn lilka_live_screen_start(
            display_id: u32,
            exclude_pid: i32,
            err_out: *mut *mut c_char,
        ) -> i32;
        fn lilka_live_screen_stop() -> i32;
        fn lilka_live_screen_poll_luma(
            out_frame_seq: *mut u64,
            out_timestamp_ms: *mut u64,
            out_display_x: *mut f64,
            out_display_y: *mut f64,
            out_display_w: *mut f64,
            out_display_h: *mut f64,
            out_scale: *mut f64,
            out_luma_64x36: *mut u8,
        ) -> i32;
        fn lilka_live_screen_grab_jpeg(
            max_width: u32,
            quality: f64,
            crop_x: f64,
            crop_y: f64,
            crop_w: f64,
            crop_h: f64,
            out_width: *mut u32,
            out_height: *mut u32,
            err_out: *mut *mut c_char,
        ) -> *mut c_char;
        fn lilka_live_screen_ocr_json(
            crop_x: f64,
            crop_y: f64,
            crop_w: f64,
            crop_h: f64,
            err_out: *mut *mut c_char,
        ) -> *mut c_char;
        fn lilka_live_screen_free_string(ptr: *mut c_char);
    }

    fn take_c_string(ptr: *mut c_char) -> Option<String> {
        if ptr.is_null() {
            return None;
        }
        let s = unsafe { CStr::from_ptr(ptr).to_string_lossy().into_owned() };
        unsafe { lilka_live_screen_free_string(ptr) };
        Some(s)
    }

    pub fn start(display_id: u32, exclude_pid: i32) -> Result<(), String> {
        let mut err_ptr: *mut c_char = ptr::null_mut();
        let rc = unsafe { lilka_live_screen_start(display_id, exclude_pid, &mut err_ptr) };
        if rc == 0 {
            return Ok(());
        }
        Err(take_c_string(err_ptr)
            .unwrap_or_else(|| format!("Live screen watch failed with code {rc}")))
    }

    pub fn stop() {
        unsafe {
            let _ = lilka_live_screen_stop();
        }
    }

    pub struct PolledFrame {
        pub frame_seq: u64,
        pub timestamp_ms: u64,
        pub display_bounds: DisplayBounds,
        pub scale_factor: f64,
        pub luma: [u8; LUMA_LEN],
    }

    pub fn poll_luma() -> Option<PolledFrame> {
        let mut frame_seq: u64 = 0;
        let mut timestamp_ms: u64 = 0;
        let mut dx: f64 = 0.0;
        let mut dy: f64 = 0.0;
        let mut dw: f64 = 0.0;
        let mut dh: f64 = 0.0;
        let mut scale: f64 = 1.0;
        let mut luma = [0u8; LUMA_LEN];

        let has_frame = unsafe {
            lilka_live_screen_poll_luma(
                &mut frame_seq,
                &mut timestamp_ms,
                &mut dx,
                &mut dy,
                &mut dw,
                &mut dh,
                &mut scale,
                luma.as_mut_ptr(),
            )
        };
        if has_frame != 1 {
            return None;
        }
        Some(PolledFrame {
            frame_seq,
            timestamp_ms,
            display_bounds: DisplayBounds {
                x: dx,
                y: dy,
                width: dw,
                height: dh,
            },
            scale_factor: scale,
            luma,
        })
    }

    pub fn grab_jpeg(
        max_width: u32,
        quality: f64,
        crop: [f64; 4],
    ) -> Result<(String, u32, u32), String> {
        let mut out_w: u32 = 0;
        let mut out_h: u32 = 0;
        let mut err_ptr: *mut c_char = ptr::null_mut();
        let ptr = unsafe {
            lilka_live_screen_grab_jpeg(
                max_width,
                quality,
                crop[0],
                crop[1],
                crop[2],
                crop[3],
                &mut out_w,
                &mut out_h,
                &mut err_ptr,
            )
        };
        if let Some(b64) = take_c_string(ptr) {
            let _ = take_c_string(err_ptr);
            return Ok((b64, out_w, out_h));
        }
        Err(take_c_string(err_ptr).unwrap_or_else(|| "Failed capturing live JPEG frame".to_string()))
    }

    pub fn ocr_json(crop: [f64; 4]) -> Result<String, String> {
        let mut err_ptr: *mut c_char = ptr::null_mut();
        let ptr = unsafe {
            lilka_live_screen_ocr_json(crop[0], crop[1], crop[2], crop[3], &mut err_ptr)
        };
        if let Some(json) = take_c_string(ptr) {
            let _ = take_c_string(err_ptr);
            return Ok(json);
        }
        Err(take_c_string(err_ptr).unwrap_or_else(|| "Failed running Vision OCR".to_string()))
    }
}

pub fn start_live_screen_watch(display_id: u32, exclude_pid: i32) -> Result<(), String> {
    #[cfg(all(target_os = "macos", lilka_live_screen))]
    {
        ffi::start(display_id, exclude_pid)?;
        if let Ok(mut guard) = tracker().lock() {
            guard.reset_active(true, now_epoch_ms());
        }
        Ok(())
    }
    #[cfg(not(all(target_os = "macos", lilka_live_screen)))]
    {
        let _ = (display_id, exclude_pid);
        Err("Live screen watch is unavailable on this platform.".to_string())
    }
}

pub fn stop_live_screen_watch() {
    #[cfg(all(target_os = "macos", lilka_live_screen))]
    ffi::stop();

    if let Ok(mut guard) = tracker().lock() {
        guard.reset_active(false, now_epoch_ms());
    }
}

pub fn mark_live_scene_baseline() {
    // Refresh from the latest frame before pinning baseline so baseline always reflects current UI.
    let _ = poll_live_scene_state();
    if let Ok(mut guard) = tracker().lock() {
        guard.mark_baseline(now_epoch_ms());
    }
}

pub fn poll_live_scene_state() -> LiveSceneState {
    let now_ms = now_epoch_ms();
    #[cfg(all(target_os = "macos", lilka_live_screen))]
    {
        let polled = ffi::poll_luma();
        if let Ok(mut guard) = tracker().lock() {
            if let Some(frame) = polled {
                return guard.update_frame(
                    frame.frame_seq,
                    frame.timestamp_ms,
                    frame.display_bounds,
                    frame.scale_factor,
                    &frame.luma,
                    now_ms,
                );
            }
            return guard.snapshot(now_ms);
        }
    }
    if let Ok(guard) = tracker().lock() {
        return guard.snapshot(now_ms);
    }
    LiveSceneState {
        active: false,
        frame_seq: 0,
        timestamp_ms: 0,
        scene_diff: 0.0,
        settled_ms: 0,
        display_bounds: DisplayBounds::default(),
        scale_factor: 1.0,
    }
}

pub fn grab_live_frame_jpeg(
    max_width: u32,
    quality: u32,
    crop_norm: Option<[f32; 4]>,
) -> Result<LiveFrameJpeg, String> {
    #[cfg(all(target_os = "macos", lilka_live_screen))]
    {
        let state = poll_live_scene_state();
        let crop = match crop_norm {
            Some([x, y, w, h]) if w > 0.0 && h > 0.0 => {
                [f64::from(x), f64::from(y), f64::from(w), f64::from(h)]
            }
            _ => [0.0, 0.0, 0.0, 0.0],
        };
        let eff_max_width = if max_width == 0 { 1280 } else { max_width };
        let eff_quality = if quality == 0 {
            0.80
        } else {
            f64::from(quality.clamp(10, 100)) / 100.0
        };
        let (base64, width, height) = ffi::grab_jpeg(eff_max_width, eff_quality, crop)?;
        Ok(LiveFrameJpeg {
            base64,
            width,
            height,
            frame_seq: state.frame_seq,
            timestamp_ms: state.timestamp_ms,
            display_bounds: state.display_bounds,
            scale_factor: state.scale_factor,
        })
    }
    #[cfg(not(all(target_os = "macos", lilka_live_screen)))]
    {
        let _ = (max_width, quality, crop_norm);
        Err("Live screen capture is unavailable on this platform.".to_string())
    }
}

pub fn ocr_live_frame(crop_norm: Option<[f32; 4]>) -> Result<Vec<OcrTextBlock>, String> {
    #[cfg(all(target_os = "macos", lilka_live_screen))]
    {
        let crop = match crop_norm {
            Some([x, y, w, h]) if w > 0.0 && h > 0.0 => {
                [f64::from(x), f64::from(y), f64::from(w), f64::from(h)]
            }
            _ => [0.0, 0.0, 0.0, 0.0],
        };
        let raw_json = ffi::ocr_json(crop)?;
        serde_json::from_str::<Vec<OcrTextBlock>>(&raw_json)
            .map_err(|e| format!("Failed parsing Vision OCR JSON: {e}"))
    }
    #[cfg(not(all(target_os = "macos", lilka_live_screen)))]
    {
        let _ = crop_norm;
        Err("Vision OCR is unavailable on this platform.".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scene_diff_ignores_isolated_cursor_block_but_detects_ui_change() {
        let base = [120u8; LUMA_LEN];
        let mut cursor_only = base;
        // Mutate a single 8x6 block (simulating a mouse cursor moving inside 1 block).
        for y in 0..6 {
            for x in 0..8 {
                cursor_only[y * LUMA_W + x] = 255;
            }
        }
        let cursor_diff = scene_diff_luma(&base, &cursor_only);
        // 4th highest block is 0, so only tiny global diff (~1/48 * 0.53 = ~0.011) registers.
        assert!(
            cursor_diff < 0.02,
            "isolated cursor diff should stay small, got {cursor_diff}"
        );

        let mut modal_open = base;
        // Mutate 6 distinct blocks (simulating a popup/modal or menu appearing).
        for y in 6..18 {
            for x in 16..40 {
                modal_open[y * LUMA_W + x] = 240;
            }
        }
        let modal_diff = scene_diff_luma(&base, &modal_open);
        assert!(
            modal_diff > 0.4,
            "multi-block UI change should register clearly, got {modal_diff}"
        );
    }

    #[test]
    fn scene_tracker_measures_diff_from_baseline_and_tracks_settle_time() {
        let mut tracker = SceneTracker::default();
        tracker.reset_active(true, 1_000);

        let bounds = DisplayBounds {
            x: 0.0,
            y: 0.0,
            width: 1512.0,
            height: 982.0,
        };
        let frame_a = [40u8; LUMA_LEN];
        let mut frame_b = frame_a;
        for y in 0..18 {
            for x in 0..32 {
                frame_b[y * LUMA_W + x] = 220;
            }
        }

        // Initial frame sets baseline.
        let s1 = tracker.update_frame(1, 1_000, bounds, 2.0, &frame_a, 1_000);
        assert!(s1.active);
        assert_eq!(s1.frame_seq, 1);
        assert_eq!(s1.scene_diff, 0.0);
        assert_eq!(s1.settled_ms, 0);

        // UI changes at t=1100ms -> scene_diff jumps and settled_ms resets to 0.
        let s2 = tracker.update_frame(2, 1_100, bounds, 2.0, &frame_b, 1_100);
        assert!(s2.scene_diff > 0.5);
        assert_eq!(s2.settled_ms, 0);

        // Identical frame content at t=1450ms -> diff from baseline stays high, settled_ms = 350ms.
        let s3 = tracker.update_frame(3, 1_450, bounds, 2.0, &frame_b, 1_450);
        assert!(s3.scene_diff > 0.5);
        assert_eq!(s3.settled_ms, 350);

        // Re-marking baseline resets scene_diff to 0 and settled_ms starts from new baseline.
        tracker.mark_baseline(1_500);
        let s4 = tracker.snapshot(1_700);
        assert_eq!(s4.scene_diff, 0.0);
        assert_eq!(s4.settled_ms, 200);
    }
}
