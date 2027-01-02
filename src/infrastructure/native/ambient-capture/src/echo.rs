//! Signal-level speaker echo suppression for dual-track meeting recordings.
//! Adapted from anomalyco/hex `src/meeting/echo.rs` (MIT License, Copyright (c) 2026 Christopher Langton).

use serde::{Deserialize, Serialize};
use std::collections::HashMap;

const FRAME_MS: u64 = 20;
const SILENT_DB: f32 = -100.0;
const LAG_MIN_FRAMES: i64 = -15;
const LAG_MAX_FRAMES: i64 = 60;
const CONTEXT_MS: u64 = 5_000;
const COUPLING_CONTEXT_MS: u64 = 60_000;
const COUPLING_BLOCK_FRAMES: i64 = 500;
const SYSTEM_ACTIVE_DB: f32 = -55.0;
const MIN_SYSTEM_FRAMES: usize = 25;
const ACTIVE_ABOVE_FLOOR_DB: f32 = 6.0;
const GAIN_PERCENTILE: f32 = 0.35;
const LOCAL_MARGIN_DB: f32 = 9.0;
const REVERB_FRAMES: i64 = 8;
const REVERB_DECAY_DB: f32 = 1.5;
const MIN_CORRELATION: f32 = 0.2;
const MIN_ACTIVE_FRAMES: usize = 10;
const MIN_GAIN_FRAMES: usize = 10;
const BLEED_MAX_LOCAL: f32 = 0.2;
const LOCAL_MIN_LOCAL: f32 = 0.5;
const BURST_WINDOW_FRAMES: usize = 50;
const BURST_MIN_FRAMES: usize = 25;

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum EchoClassification {
    Bleed,
    Local,
    Uncertain,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SegmentEchoAssessment {
    pub start_ms: u64,
    pub end_ms: u64,
    pub signal: EchoClassification,
    pub local_share: f32,
    pub local_burst_frames: usize,
}

fn frame_energies_db(samples: &[f32], sample_rate: u32) -> Vec<f32> {
    if sample_rate == 0 || samples.is_empty() {
        return Vec::new();
    }
    let frame_len = (sample_rate as usize * FRAME_MS as usize / 1_000).max(1);
    let count = samples.len() / frame_len;
    let mut frames = Vec::with_capacity(count);
    for idx in 0..count {
        let slice = &samples[idx * frame_len..(idx + 1) * frame_len];
        let sum: f64 = slice.iter().map(|&s| f64::from(s) * f64::from(s)).sum();
        let db = (10.0 * (sum / frame_len as f64 + 1e-10).log10()) as f32;
        frames.push(db);
    }
    frames
}

fn at_db(frames: &[f32], idx: i64) -> f32 {
    usize::try_from(idx)
        .ok()
        .and_then(|i| frames.get(i))
        .copied()
        .unwrap_or(SILENT_DB)
}

fn pearson(pairs: &[(f32, f32)]) -> f32 {
    let n = pairs.len() as f64;
    if n < 2.0 {
        return 0.0;
    }
    let mean_x: f64 = pairs.iter().map(|(x, _)| f64::from(*x)).sum::<f64>() / n;
    let mean_y: f64 = pairs.iter().map(|(_, y)| f64::from(*y)).sum::<f64>() / n;
    let mut cov = 0.0;
    let mut var_x = 0.0;
    let mut var_y = 0.0;
    for &(x, y) in pairs {
        let dx = f64::from(x) - mean_x;
        let dy = f64::from(y) - mean_y;
        cov += dx * dy;
        var_x += dx * dx;
        var_y += dy * dy;
    }
    if var_x <= 1e-9 || var_y <= 1e-9 {
        return 0.0;
    }
    (cov / (var_x * var_y).sqrt()) as f32
}

fn percentile(values: &mut [f32], p: f32) -> f32 {
    if values.is_empty() {
        return SILENT_DB;
    }
    values.sort_by(|a, b| a.total_cmp(b));
    let idx = ((values.len() - 1) as f32 * p.clamp(0.0, 1.0)).round() as usize;
    values[idx.min(values.len() - 1)]
}

fn estimate_coupling(
    mic: &[f32],
    sys: &[f32],
    first: i64,
    last: i64,
    cache: &mut HashMap<i64, Option<(f32, i64)>>,
) -> Option<(f32, i64)> {
    let block = (first + last) / 2 / COUPLING_BLOCK_FRAMES;
    if let Some(cached) = cache.get(&block) {
        return *cached;
    }
    let center = block * COUPLING_BLOCK_FRAMES + COUPLING_BLOCK_FRAMES / 2;
    let reach = (COUPLING_CONTEXT_MS / FRAME_MS) as i64;
    let start = (center - reach).max(0);
    let end = (center + reach).min(mic.len() as i64);
    let mut best: Option<(f32, i64)> = None;
    let mut pairs = Vec::with_capacity((end - start).max(0) as usize);
    for lag in LAG_MIN_FRAMES..=LAG_MAX_FRAMES {
        pairs.clear();
        for frame in start..end {
            let sys_db = at_db(sys, frame - lag);
            if sys_db > SYSTEM_ACTIVE_DB {
                pairs.push((at_db(mic, frame), sys_db));
            }
        }
        if pairs.len() < MIN_SYSTEM_FRAMES {
            continue;
        }
        let corr = pearson(&pairs);
        if best.is_none_or(|(b, _)| corr > b) {
            best = Some((corr, lag));
        }
    }
    cache.insert(block, best);
    best
}

fn predicted_system_db(sys: &[f32], frame: i64, lag: i64) -> f32 {
    let mut peak = SILENT_DB;
    for r in 0..=REVERB_FRAMES {
        let s = at_db(sys, frame - lag - r) - (r as f32 * REVERB_DECAY_DB);
        if s > peak {
            peak = s;
        }
    }
    peak
}

pub fn assess_microphone_segments(
    mic_samples: &[f32],
    sys_samples: &[f32],
    sample_rate: u32,
    segments: &[(u64, u64)],
) -> Vec<SegmentEchoAssessment> {
    let mic = frame_energies_db(mic_samples, sample_rate);
    let sys = frame_energies_db(sys_samples, sample_rate);
    let mut cache = HashMap::new();

    segments
        .iter()
        .map(|&(start_ms, end_ms)| {
            let first = (start_ms / FRAME_MS) as i64;
            let last = ((end_ms.max(start_ms + FRAME_MS)) / FRAME_MS) as i64;
            let Some((corr, lag)) = estimate_coupling(&mic, &sys, first, last, &mut cache) else {
                return SegmentEchoAssessment {
                    start_ms,
                    end_ms,
                    signal: EchoClassification::Local,
                    local_share: 1.0,
                    local_burst_frames: (last - first).max(0) as usize,
                };
            };
            if corr < MIN_CORRELATION {
                return SegmentEchoAssessment {
                    start_ms,
                    end_ms,
                    signal: EchoClassification::Local,
                    local_share: 1.0,
                    local_burst_frames: (last - first).max(0) as usize,
                };
            }

            let ctx = (CONTEXT_MS / FRAME_MS) as i64;
            let ctx_start = (first - ctx).max(0);
            let ctx_end = (last + ctx).min(mic.len() as i64);
            let mut floor_vals = Vec::new();
            let mut gain_vals = Vec::new();
            for frame in ctx_start..ctx_end {
                let m = at_db(&mic, frame);
                let s = predicted_system_db(&sys, frame, lag);
                if s <= SYSTEM_ACTIVE_DB {
                    floor_vals.push(m);
                } else {
                    gain_vals.push(m - s);
                }
            }
            let noise_floor = if floor_vals.len() >= 10 {
                percentile(&mut floor_vals, 0.25)
            } else {
                -70.0
            };
            if gain_vals.len() < MIN_GAIN_FRAMES {
                return SegmentEchoAssessment {
                    start_ms,
                    end_ms,
                    signal: EchoClassification::Local,
                    local_share: 1.0,
                    local_burst_frames: (last - first).max(0) as usize,
                };
            }
            let bleed_gain = percentile(&mut gain_vals, GAIN_PERCENTILE);

            let mut active = 0usize;
            let mut local_flags = Vec::with_capacity((last - first).max(0) as usize);
            for frame in first..last {
                let m = at_db(&mic, frame);
                let is_active = m > noise_floor + ACTIVE_ABOVE_FLOOR_DB;
                if !is_active {
                    local_flags.push(false);
                    continue;
                }
                active += 1;
                let predicted = predicted_system_db(&sys, frame, lag) + bleed_gain;
                local_flags.push(m > predicted + LOCAL_MARGIN_DB);
            }

            if active < MIN_ACTIVE_FRAMES {
                return SegmentEchoAssessment {
                    start_ms,
                    end_ms,
                    signal: EchoClassification::Uncertain,
                    local_share: 0.0,
                    local_burst_frames: 0,
                };
            }
            let local_count = local_flags.iter().filter(|&&v| v).count();
            let local_share = local_count as f32 / active as f32;
            let mut burst = 0usize;
            let mut running = 0usize;
            for (idx, &flag) in local_flags.iter().enumerate() {
                if flag {
                    running += 1;
                }
                if idx >= BURST_WINDOW_FRAMES && local_flags[idx - BURST_WINDOW_FRAMES] {
                    running -= 1;
                }
                if running > burst {
                    burst = running;
                }
            }

            let signal = if burst >= BURST_MIN_FRAMES || local_share >= LOCAL_MIN_LOCAL {
                EchoClassification::Local
            } else if local_share <= BLEED_MAX_LOCAL {
                EchoClassification::Bleed
            } else {
                EchoClassification::Uncertain
            };
            SegmentEchoAssessment {
                start_ms,
                end_ms,
                signal,
                local_share,
                local_burst_frames: burst,
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn modulated_tone(len: usize, rate: u32, amp: f32) -> Vec<f32> {
        (0..len)
            .map(|i| {
                let t = i as f32 / rate as f32;
                let env = if ((t * 2.5) as usize) % 2 == 0 { 1.0 } else { 0.05 };
                amp * env * (2.0 * std::f32::consts::PI * 440.0 * t).sin()
            })
            .collect()
    }

    #[test]
    fn classifies_delayed_attenuated_bleed_vs_double_talk() {
        let rate = 16_000u32;
        let len = (rate * 6) as usize;
        let sys = modulated_tone(len, rate, 0.5);
        // Simulate speaker bleed delayed by 60 ms (3 frames) attenuated by -12 dB (0.25x)
        let delay = (rate * 60 / 1000) as usize;
        let mut mic = vec![0.0f32; len];
        for i in delay..len {
            mic[i] = sys[i - delay] * 0.25;
        }
        // Add loud local double-talk between 3.5s and 5.2s
        for i in (rate as usize * 35 / 10)..(rate as usize * 52 / 10) {
            let t = i as f32 / rate as f32;
            mic[i] += 0.65 * (2.0 * std::f32::consts::PI * 220.0 * t).sin();
        }

        let results = assess_microphone_segments(&mic, &sys, rate, &[(500, 2800), (3500, 5200)]);
        assert_eq!(results[0].signal, EchoClassification::Bleed);
        assert_eq!(results[1].signal, EchoClassification::Local);
    }
}
