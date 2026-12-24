//! Lossless microphone capture via cpal, resampled to 16 kHz mono WAV with live RMS metering,
//! plus streaming adaptive energy VAD capture for Handoff hands-free / live voice turns.

use serde::Serialize;
use std::collections::VecDeque;
use std::fs::File;
use std::io::{BufWriter, Write};
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::Arc;

pub const TARGET_SAMPLE_RATE: u32 = 16_000;
pub const VAD_FRAME_SAMPLES: usize = 512; // 32 ms at 16 kHz
pub const DEFAULT_VAD_SILENCE_MS: u64 = 450;
pub const DEFAULT_VAD_THRESHOLD_RMS: f32 = 0.008;
const VAD_PRE_ROLL_FRAMES: usize = 6; // ~192 ms pre-roll so onset syllables are preserved
const VAD_ONSET_FRAMES: usize = 2; // 64 ms consecutive speech onset
const VAD_MAX_UTTERANCE_SAMPLES: usize = TARGET_SAMPLE_RATE as usize * 120; // 120s safety cap
const VAD_EVENT_QUEUE_CAP: usize = 512;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum InputTransportKind {
    BuiltIn,
    ExternalPhysical,
    Virtual,
    Unknown,
}

#[derive(Clone, Debug)]
pub struct CandidateInputDevice {
    pub name: String,
    pub is_default: bool,
    pub transport: InputTransportKind,
}

/// Pure, unit-testable input device selection.
/// When the user left the mic on "System Default" (`preferred == None`), the MacBook lid is closed
/// (`clamshell_closed == true`), and macOS still points default input to the built-in MacBook mic
/// (which Apple Silicon physically disconnects into pure digital zeros), prefer the first external
/// physical microphone (e.g. USB webcam / headset / Bluetooth / Continuity) over virtual devices.
pub fn choose_best_input_device_index(
    devices: &[CandidateInputDevice],
    preferred: Option<&str>,
    clamshell_closed: bool,
) -> Option<usize> {
    if devices.is_empty() {
        return None;
    }
    if let Some(target) = preferred.map(str::trim).filter(|s| !s.is_empty()) {
        if let Some(idx) = devices.iter().position(|d| d.name == target) {
            return Some(idx);
        }
    }
    let default_idx = devices.iter().position(|d| d.is_default);
    if let Some(idx) = default_idx {
        let is_clamshell_muted_builtin =
            clamshell_closed && devices[idx].transport == InputTransportKind::BuiltIn;
        if !is_clamshell_muted_builtin {
            return Some(idx);
        }
    }
    if let Some(idx) = devices
        .iter()
        .position(|d| d.transport == InputTransportKind::ExternalPhysical)
    {
        return Some(idx);
    }
    if !clamshell_closed {
        if let Some(idx) = devices
            .iter()
            .position(|d| d.transport == InputTransportKind::BuiltIn)
        {
            return Some(idx);
        }
    }
    default_idx.or(Some(0))
}

/// Selects the next physical fallback microphone when an auto-selected device emits pure digital
/// silence (`0.0` across every sample) while not muted.
pub fn choose_failover_input_device_index(
    devices: &[CandidateInputDevice],
    excluded_names: &[String],
    clamshell_closed: bool,
) -> Option<usize> {
    let is_excluded = |name: &str| excluded_names.iter().any(|ex| ex == name);
    if let Some(idx) = devices.iter().position(|d| {
        !is_excluded(&d.name) && d.transport == InputTransportKind::ExternalPhysical
    }) {
        return Some(idx);
    }
    if !clamshell_closed {
        if let Some(idx) = devices
            .iter()
            .position(|d| !is_excluded(&d.name) && d.transport == InputTransportKind::BuiltIn)
        {
            return Some(idx);
        }
    }
    devices
        .iter()
        .position(|d| !is_excluded(&d.name) && d.transport == InputTransportKind::Unknown)
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioInputDeviceInfo {
    pub id: String,
    pub name: String,
    pub is_default: bool,
    pub transport: String,
    pub clamshell_muted: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MicCaptureSummary {
    pub output_path: String,
    pub duration_ms: u64,
    pub sample_count: usize,
    pub digital_silence: bool,
    pub peak_rms: f32,
    pub device_name: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MicVadEvent {
    pub kind: String, // "speech_start" | "speech_chunk" | "speech_end"
    pub utterance_id: u64,
    pub timestamp_ms: u64,
    pub rms: f32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pcm16_base64: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sample_rate: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub audio_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub duration_ms: Option<u64>,
}

#[derive(Clone, Debug, PartialEq)]
pub enum VadSignal {
    SpeechStart {
        timestamp_ms: u64,
        rms: f32,
    },
    SpeechChunk {
        samples: Vec<f32>,
        timestamp_ms: u64,
        rms: f32,
    },
    SpeechEnd {
        samples: Vec<f32>,
        duration_ms: u64,
        timestamp_ms: u64,
        peak_rms: f32,
    },
}

/// Pure, unit-testable adaptive energy VAD state machine with onset debounce, pre-roll,
/// silence hangtime endpointing, and TTS ducking (suppresses self-echo unless barge-in >= 3x).
pub struct AdaptiveVadStateMachine {
    silence_ms: u64,
    threshold_rms: f32,
    noise_floor: f32,
    ducked: bool,
    in_speech: bool,
    consecutive_speech_frames: usize,
    silence_accum_ms: u64,
    peak_rms: f32,
    pre_roll: VecDeque<Vec<f32>>,
    utterance_samples: Vec<f32>,
}

impl AdaptiveVadStateMachine {
    pub fn new(silence_ms: u64, threshold_rms: f32) -> Self {
        let eff_silence = if silence_ms == 0 {
            DEFAULT_VAD_SILENCE_MS
        } else {
            silence_ms.clamp(120, 5_000)
        };
        let eff_threshold = if threshold_rms <= 0.0 || !threshold_rms.is_finite() {
            DEFAULT_VAD_THRESHOLD_RMS
        } else {
            threshold_rms.clamp(0.003, 0.5)
        };
        Self {
            silence_ms: eff_silence,
            threshold_rms: eff_threshold,
            noise_floor: eff_threshold * 0.35,
            ducked: false,
            in_speech: false,
            consecutive_speech_frames: 0,
            silence_accum_ms: 0,
            peak_rms: 0.0,
            pre_roll: VecDeque::with_capacity(VAD_PRE_ROLL_FRAMES + 1),
            utterance_samples: Vec::new(),
        }
    }

    pub fn set_ducked(&mut self, ducked: bool) {
        self.ducked = ducked;
        if ducked && !self.in_speech {
            self.consecutive_speech_frames = 0;
        }
    }

    #[cfg(test)]
    pub fn is_ducked(&self) -> bool {
        self.ducked
    }

    #[cfg(test)]
    pub fn in_speech(&self) -> bool {
        self.in_speech
    }

    fn base_threshold(&self) -> f32 {
        self.threshold_rms
            .max((self.noise_floor * 2.5).min(self.threshold_rms * 3.0))
    }

    pub fn push_frame(&mut self, frame_16k: &[f32], now_ms: u64) -> Vec<VadSignal> {
        let mut signals = Vec::new();
        if frame_16k.is_empty() {
            return signals;
        }
        let rms = compute_rms(frame_16k);
        let frame_ms = ((frame_16k.len() as u64 * 1000) / u64::from(TARGET_SAMPLE_RATE)).max(1);
        let base_threshold = self.base_threshold();
        let onset_threshold = if self.ducked {
            base_threshold * 3.0
        } else {
            base_threshold
        };
        let continue_threshold = if self.ducked {
            base_threshold * 2.2
        } else {
            base_threshold * 0.7
        };

        if !self.in_speech {
            if self.pre_roll.len() >= VAD_PRE_ROLL_FRAMES {
                self.pre_roll.pop_front();
            }
            self.pre_roll.push_back(frame_16k.to_vec());

            if rms >= onset_threshold {
                self.consecutive_speech_frames += 1;
                if self.consecutive_speech_frames >= VAD_ONSET_FRAMES {
                    self.in_speech = true;
                    self.silence_accum_ms = 0;
                    self.peak_rms = rms;
                    self.utterance_samples.clear();

                    let mut pre_roll_flat = Vec::new();
                    while let Some(chunk) = self.pre_roll.pop_front() {
                        pre_roll_flat.extend_from_slice(&chunk);
                    }
                    self.utterance_samples.extend_from_slice(&pre_roll_flat);

                    signals.push(VadSignal::SpeechStart {
                        timestamp_ms: now_ms,
                        rms,
                    });
                    if !pre_roll_flat.is_empty() {
                        signals.push(VadSignal::SpeechChunk {
                            samples: pre_roll_flat,
                            timestamp_ms: now_ms,
                            rms,
                        });
                    }
                }
            } else {
                self.consecutive_speech_frames = 0;
                if !self.ducked {
                    let alpha = if rms < self.noise_floor { 0.08 } else { 0.02 };
                    self.noise_floor = self.noise_floor * (1.0 - alpha) + rms * alpha;
                }
            }
            return signals;
        }

        // Currently in speech.
        self.utterance_samples.extend_from_slice(frame_16k);
        if rms > self.peak_rms {
            self.peak_rms = rms;
        }
        signals.push(VadSignal::SpeechChunk {
            samples: frame_16k.to_vec(),
            timestamp_ms: now_ms,
            rms,
        });

        if rms >= continue_threshold {
            self.silence_accum_ms = 0;
        } else {
            self.silence_accum_ms = self.silence_accum_ms.saturating_add(frame_ms);
        }

        if self.silence_accum_ms >= self.silence_ms
            || self.utterance_samples.len() >= VAD_MAX_UTTERANCE_SAMPLES
        {
            if let Some(end_sig) = self.finish_utterance(now_ms) {
                signals.push(end_sig);
            }
        }
        signals
    }

    pub fn flush(&mut self, now_ms: u64) -> Option<VadSignal> {
        if !self.in_speech || self.utterance_samples.is_empty() {
            self.in_speech = false;
            self.consecutive_speech_frames = 0;
            self.silence_accum_ms = 0;
            self.pre_roll.clear();
            return None;
        }
        self.finish_utterance(now_ms)
    }

    fn finish_utterance(&mut self, now_ms: u64) -> Option<VadSignal> {
        let samples = std::mem::take(&mut self.utterance_samples);
        let peak_rms = self.peak_rms;
        self.in_speech = false;
        self.consecutive_speech_frames = 0;
        self.silence_accum_ms = 0;
        self.peak_rms = 0.0;
        self.pre_roll.clear();
        if samples.is_empty() {
            return None;
        }
        let duration_ms = (samples.len() as u64 * 1000) / u64::from(TARGET_SAMPLE_RATE);
        Some(VadSignal::SpeechEnd {
            samples,
            duration_ms,
            timestamp_ms: now_ms,
            peak_rms,
        })
    }
}

pub fn pcm16_le_bytes(samples: &[f32]) -> Vec<u8> {
    let mut out = Vec::with_capacity(samples.len() * 2);
    for &sample in samples {
        let clamped = sample.clamp(-1.0, 1.0);
        let pcm = (clamped * 32767.0).round() as i16;
        out.extend_from_slice(&pcm.to_le_bytes());
    }
    out
}

pub fn encode_base64(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    let mut i = 0;
    while i + 3 <= bytes.len() {
        let n = (u32::from(bytes[i]) << 16)
            | (u32::from(bytes[i + 1]) << 8)
            | u32::from(bytes[i + 2]);
        out.push(TABLE[((n >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((n >> 12) & 0x3F) as usize] as char);
        out.push(TABLE[((n >> 6) & 0x3F) as usize] as char);
        out.push(TABLE[(n & 0x3F) as usize] as char);
        i += 3;
    }
    let rem = bytes.len() - i;
    if rem == 1 {
        let n = u32::from(bytes[i]) << 16;
        out.push(TABLE[((n >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((n >> 12) & 0x3F) as usize] as char);
        out.push('=');
        out.push('=');
    } else if rem == 2 {
        let n = (u32::from(bytes[i]) << 16) | (u32::from(bytes[i + 1]) << 8);
        out.push(TABLE[((n >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((n >> 12) & 0x3F) as usize] as char);
        out.push(TABLE[((n >> 6) & 0x3F) as usize] as char);
        out.push('=');
    }
    out
}

pub fn compute_rms(samples: &[f32]) -> f32 {
    if samples.is_empty() {
        return 0.0;
    }
    let sum: f64 = samples.iter().map(|&s| f64::from(s) * f64::from(s)).sum();
    (sum / samples.len() as f64).sqrt().clamp(0.0, 1.0) as f32
}

/// Anti-aliased box-averaging mono resampler from `src_rate` to `dst_rate`.
/// When downsampling (e.g. 48 kHz -> 16 kHz), integrates exact sample coverage over each output
/// window instead of point-sampling so voice harmonics stay clean without aliasing or clicks.
pub fn resample_mono(input: &[f32], src_rate: u32, dst_rate: u32) -> Vec<f32> {
    if input.is_empty() || src_rate == 0 || dst_rate == 0 {
        return Vec::new();
    }
    if src_rate == dst_rate {
        return input.to_vec();
    }
    let ratio = f64::from(src_rate) / f64::from(dst_rate);
    let out_len = ((input.len() as f64) / ratio).floor() as usize;
    let mut out = Vec::with_capacity(out_len);
    if ratio > 1.0 {
        let len_f = input.len() as f64;
        for idx in 0..out_len {
            let start = idx as f64 * ratio;
            let end = ((idx + 1) as f64 * ratio).min(len_f);
            let i0 = (start.floor() as usize).min(input.len() - 1);
            let i1 = (end.ceil() as usize).max(i0 + 1).min(input.len());
            let mut sum = 0.0f64;
            let mut weight_sum = 0.0f64;
            for (i, &sample) in input[i0..i1].iter().enumerate() {
                let s = (i0 + i) as f64;
                let w = ((s + 1.0).min(end) - s.max(start)).max(0.0);
                sum += f64::from(sample) * w;
                weight_sum += w;
            }
            out.push(if weight_sum > 0.0 {
                (sum / weight_sum) as f32
            } else {
                0.0
            });
        }
    } else {
        for idx in 0..out_len {
            let pos = idx as f64 * ratio;
            let i0 = (pos.floor() as usize).min(input.len() - 1);
            let i1 = (i0 + 1).min(input.len() - 1);
            let frac = (pos - i0 as f64) as f32;
            out.push(input[i0] * (1.0 - frac) + input[i1] * frac);
        }
    }
    out
}

fn gcd_u32(mut a: u32, mut b: u32) -> u32 {
    while b != 0 {
        let r = a % b;
        a = b;
        b = r;
    }
    a.max(1)
}

/// Resamples complete exact rate blocks from `pending_raw`, keeping fractional remainder samples
/// for the next callback so streaming decimation never drops samples or introduces clicks.
pub fn drain_resampled_blocks(pending_raw: &mut Vec<f32>, src_rate: u32, dst_rate: u32) -> Vec<f32> {
    if pending_raw.is_empty() || src_rate == 0 || dst_rate == 0 {
        return Vec::new();
    }
    if src_rate == dst_rate {
        return std::mem::take(pending_raw);
    }
    let block_in = (src_rate / gcd_u32(src_rate, dst_rate)) as usize;
    let usable = (pending_raw.len() / block_in) * block_in;
    if usable == 0 {
        return Vec::new();
    }
    let out = resample_mono(&pending_raw[..usable], src_rate, dst_rate);
    pending_raw.drain(..usable);
    out
}

/// Writes 16-bit PCM mono WAV at `sample_rate` with 0600 permissions on Unix.
pub fn write_pcm16_wav(path: &Path, samples: &[f32], sample_rate: u32) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("Failed creating WAV dir: {e}"))?;
    }
    let file = File::create(path).map_err(|e| format!("Failed creating WAV file: {e}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = file.set_permissions(std::fs::Permissions::from_mode(0o600));
    }
    let mut writer = BufWriter::new(file);
    let num_channels: u16 = 1;
    let bits_per_sample: u16 = 16;
    let byte_rate = sample_rate * u32::from(num_channels) * u32::from(bits_per_sample / 8);
    let block_align = num_channels * (bits_per_sample / 8);
    let data_bytes = (samples.len() * 2) as u32;
    let riff_size = 36u32.saturating_add(data_bytes);

    writer.write_all(b"RIFF").map_err(|e| e.to_string())?;
    writer.write_all(&riff_size.to_le_bytes()).map_err(|e| e.to_string())?;
    writer.write_all(b"WAVE").map_err(|e| e.to_string())?;
    writer.write_all(b"fmt ").map_err(|e| e.to_string())?;
    writer.write_all(&16u32.to_le_bytes()).map_err(|e| e.to_string())?;
    writer.write_all(&1u16.to_le_bytes()).map_err(|e| e.to_string())?; // PCM
    writer.write_all(&num_channels.to_le_bytes()).map_err(|e| e.to_string())?;
    writer.write_all(&sample_rate.to_le_bytes()).map_err(|e| e.to_string())?;
    writer.write_all(&byte_rate.to_le_bytes()).map_err(|e| e.to_string())?;
    writer.write_all(&block_align.to_le_bytes()).map_err(|e| e.to_string())?;
    writer.write_all(&bits_per_sample.to_le_bytes()).map_err(|e| e.to_string())?;
    writer.write_all(b"data").map_err(|e| e.to_string())?;
    writer.write_all(&data_bytes.to_le_bytes()).map_err(|e| e.to_string())?;
    for &sample in samples {
        let clamped = sample.clamp(-1.0, 1.0);
        let pcm = (clamped * 32767.0).round() as i16;
        writer.write_all(&pcm.to_le_bytes()).map_err(|e| e.to_string())?;
    }
    writer.flush().map_err(|e| e.to_string())
}

#[cfg(target_os = "macos")]
pub(crate) mod macos_mic {
    use super::*;
    use crate::audio_ring::{sample_ring, SampleConsumer};
    use core_foundation::base::{CFRelease, CFTypeRef, TCFType};
    use core_foundation::boolean::CFBoolean;
    use core_foundation::string::{CFString, CFStringRef};
    use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
    use objc2_core_audio::{
        kAudioObjectPropertyElementMain, kAudioObjectPropertyScopeGlobal, kAudioObjectSystemObject,
        AudioObjectGetPropertyData, AudioObjectGetPropertyDataSize, AudioObjectID,
        AudioObjectPropertyAddress,
    };
    use std::collections::HashMap;
    use std::ffi::{c_char, c_void};
    use std::mem::size_of;
    use std::path::PathBuf;
    use std::ptr::NonNull;
    use std::sync::{Mutex, OnceLock};
    use std::thread::{self, JoinHandle};
    use std::time::{Duration, Instant};

    const PROP_DEVICES: u32 = u32::from_be_bytes(*b"dev#");
    const PROP_DEVICE_NAME_CFSTR: u32 = u32::from_be_bytes(*b"lnam");
    const PROP_TRANSPORT_TYPE: u32 = u32::from_be_bytes(*b"tran");
    const TRANSPORT_BUILT_IN: u32 = u32::from_be_bytes(*b"bltn");
    const TRANSPORT_VIRTUAL: u32 = u32::from_be_bytes(*b"virt");
    const TRANSPORT_AGGREGATE: u32 = u32::from_be_bytes(*b"grup");
    const TRANSPORT_USB: u32 = u32::from_be_bytes(*b"usb ");
    const TRANSPORT_BLUETOOTH: u32 = u32::from_be_bytes(*b"blue");
    const TRANSPORT_BLUETOOTH_LE: u32 = u32::from_be_bytes(*b"blea");
    const TRANSPORT_CONTINUITY_WIRED: u32 = u32::from_be_bytes(*b"ccwd");
    const TRANSPORT_CONTINUITY_WIRELESS: u32 = u32::from_be_bytes(*b"ccwl");
    const TRANSPORT_THUNDERBOLT: u32 = u32::from_be_bytes(*b"thun");
    const TRANSPORT_DISPLAYPORT: u32 = u32::from_be_bytes(*b"dprt");
    const TRANSPORT_HDMI: u32 = u32::from_be_bytes(*b"hdmi");
    const TRANSPORT_PCI: u32 = u32::from_be_bytes(*b"pci ");
    const TRANSPORT_FIREWIRE: u32 = u32::from_be_bytes(*b"1394");
    const TRANSPORT_AIRPLAY: u32 = u32::from_be_bytes(*b"airp");

    const SILENCE_FAILOVER_MS: u64 = 400;

    #[link(name = "IOKit", kind = "framework")]
    extern "C" {
        fn IORegistryEntryFromPath(main_port: u32, path: *const c_char) -> u32;
        fn IORegistryEntryCreateCFProperty(
            entry: u32,
            key: CFStringRef,
            allocator: CFTypeRef,
            options: u32,
        ) -> CFTypeRef;
        fn IOObjectRelease(object: u32) -> i32;
    }

    pub fn is_clamshell_closed() -> bool {
        const ROOT_DOMAIN_PATH: &[u8] = b"IOPower:/IOPowerConnection/IOPMrootDomain\0";
        unsafe {
            let entry = IORegistryEntryFromPath(0, ROOT_DOMAIN_PATH.as_ptr().cast::<c_char>());
            if entry == 0 {
                return false;
            }
            let key = CFString::new("AppleClamshellState");
            let prop =
                IORegistryEntryCreateCFProperty(entry, key.as_concrete_TypeRef(), std::ptr::null(), 0);
            IOObjectRelease(entry);
            if prop.is_null() {
                return false;
            }
            let closed = CFBoolean::wrap_under_get_rule(prop.cast()) == CFBoolean::true_value();
            CFRelease(prop);
            closed
        }
    }

    fn classify_transport(raw: u32) -> (InputTransportKind, &'static str) {
        match raw {
            TRANSPORT_BUILT_IN => (InputTransportKind::BuiltIn, "built_in"),
            TRANSPORT_VIRTUAL | TRANSPORT_AGGREGATE => (InputTransportKind::Virtual, "virtual"),
            TRANSPORT_USB => (InputTransportKind::ExternalPhysical, "usb"),
            TRANSPORT_BLUETOOTH | TRANSPORT_BLUETOOTH_LE => {
                (InputTransportKind::ExternalPhysical, "bluetooth")
            }
            TRANSPORT_CONTINUITY_WIRED | TRANSPORT_CONTINUITY_WIRELESS => {
                (InputTransportKind::ExternalPhysical, "continuity")
            }
            TRANSPORT_THUNDERBOLT
            | TRANSPORT_DISPLAYPORT
            | TRANSPORT_HDMI
            | TRANSPORT_PCI
            | TRANSPORT_FIREWIRE
            | TRANSPORT_AIRPLAY => (InputTransportKind::ExternalPhysical, "external"),
            _ => (InputTransportKind::Unknown, "unknown"),
        }
    }

    fn query_coreaudio_transports() -> HashMap<String, (InputTransportKind, &'static str)> {
        let mut map = HashMap::new();
        let list_addr = AudioObjectPropertyAddress {
            mSelector: PROP_DEVICES,
            mScope: kAudioObjectPropertyScopeGlobal,
            mElement: kAudioObjectPropertyElementMain,
        };
        let mut data_size: u32 = 0;
        let status = unsafe {
            AudioObjectGetPropertyDataSize(
                kAudioObjectSystemObject as AudioObjectID,
                NonNull::from(&list_addr),
                0,
                std::ptr::null(),
                NonNull::from(&mut data_size),
            )
        };
        if status != 0 || data_size == 0 {
            return map;
        }
        let count = (data_size as usize) / size_of::<AudioObjectID>();
        let mut ids = vec![0 as AudioObjectID; count];
        let status = unsafe {
            AudioObjectGetPropertyData(
                kAudioObjectSystemObject as AudioObjectID,
                NonNull::from(&list_addr),
                0,
                std::ptr::null(),
                NonNull::from(&mut data_size),
                NonNull::new(ids.as_mut_ptr().cast::<c_void>()).unwrap(),
            )
        };
        if status != 0 {
            return map;
        }
        for dev_id in ids {
            let name_addr = AudioObjectPropertyAddress {
                mSelector: PROP_DEVICE_NAME_CFSTR,
                mScope: kAudioObjectPropertyScopeGlobal,
                mElement: kAudioObjectPropertyElementMain,
            };
            let mut cf_name: CFStringRef = std::ptr::null();
            let mut name_size = size_of::<CFStringRef>() as u32;
            let name_ok = unsafe {
                AudioObjectGetPropertyData(
                    dev_id,
                    NonNull::from(&name_addr),
                    0,
                    std::ptr::null(),
                    NonNull::from(&mut name_size),
                    NonNull::from(&mut cf_name).cast::<c_void>(),
                )
            };
            if name_ok != 0 || cf_name.is_null() {
                continue;
            }
            let name = unsafe { CFString::wrap_under_create_rule(cf_name) }.to_string();

            let tran_addr = AudioObjectPropertyAddress {
                mSelector: PROP_TRANSPORT_TYPE,
                mScope: kAudioObjectPropertyScopeGlobal,
                mElement: kAudioObjectPropertyElementMain,
            };
            let mut transport_raw: u32 = 0;
            let mut tran_size = size_of::<u32>() as u32;
            let tran_ok = unsafe {
                AudioObjectGetPropertyData(
                    dev_id,
                    NonNull::from(&tran_addr),
                    0,
                    std::ptr::null(),
                    NonNull::from(&mut tran_size),
                    NonNull::from(&mut transport_raw).cast::<c_void>(),
                )
            };
            let entry = if tran_ok == 0 {
                classify_transport(transport_raw)
            } else {
                (InputTransportKind::Unknown, "unknown")
            };
            map.insert(name, entry);
        }
        map
    }

    fn enumerate_cpal_inputs() -> (Vec<(cpal::Device, CandidateInputDevice, &'static str)>, bool) {
        let host = cpal::default_host();
        let default_name = host
            .default_input_device()
            .and_then(|d| d.name().ok())
            .unwrap_or_default();
        let transports = query_coreaudio_transports();
        let clamshell_closed = is_clamshell_closed();
        let Ok(devices) = host.input_devices() else {
            return (Vec::new(), clamshell_closed);
        };
        let list = devices
            .filter_map(|dev| {
                let name = dev.name().ok()?;
                let (kind, label) = transports
                    .get(&name)
                    .copied()
                    .unwrap_or((InputTransportKind::Unknown, "unknown"));
                let candidate = CandidateInputDevice {
                    is_default: name == default_name,
                    name,
                    transport: kind,
                };
                Some((dev, candidate, label))
            })
            .collect();
        (list, clamshell_closed)
    }

    pub fn resolve_input_device(preferred: Option<&str>) -> Result<(cpal::Device, String), String> {
        let (mut entries, clamshell_closed) = enumerate_cpal_inputs();
        if entries.is_empty() {
            let host = cpal::default_host();
            let dev = host
                .default_input_device()
                .ok_or_else(|| "No audio input device available.".to_string())?;
            let name = dev.name().unwrap_or_else(|_| "Default".to_string());
            return Ok((dev, name));
        }
        let candidates: Vec<CandidateInputDevice> = entries.iter().map(|(_, c, _)| c.clone()).collect();
        let idx = choose_best_input_device_index(&candidates, preferred, clamshell_closed)
            .ok_or_else(|| "No audio input device available.".to_string())?;
        let (dev, cand, _) = entries.swap_remove(idx);
        Ok((dev, cand.name))
    }

    fn open_cpal_stream(
        device: &cpal::Device,
        err_prefix: &'static str,
    ) -> Result<(cpal::Stream, u32, SampleConsumer), String> {
        let supported = device
            .default_input_config()
            .map_err(|e| format!("Failed reading default mic config: {e}"))?;
        let src_rate = supported.sample_rate().0;
        let channels = supported.channels() as usize;
        let sample_format = supported.sample_format();
        let stream_config: cpal::StreamConfig = supported.into();
        let (producer, consumer) = sample_ring(src_rate);

        let err_fn = move |err| {
            eprintln!("[{err_prefix}] stream error: {err}");
        };
        let stream = match sample_format {
            cpal::SampleFormat::F32 => device.build_input_stream(
                &stream_config,
                move |data: &[f32], _| producer.push_interleaved_mono(data, channels),
                err_fn,
                None,
            ),
            cpal::SampleFormat::I16 => device.build_input_stream(
                &stream_config,
                move |data: &[i16], _| {
                    let converted: Vec<f32> =
                        data.iter().map(|&s| f32::from(s) / 32768.0).collect();
                    producer.push_interleaved_mono(&converted, channels);
                },
                err_fn,
                None,
            ),
            cpal::SampleFormat::U16 => device.build_input_stream(
                &stream_config,
                move |data: &[u16], _| {
                    let converted: Vec<f32> = data
                        .iter()
                        .map(|&s| (f32::from(s) - 32768.0) / 32768.0)
                        .collect();
                    producer.push_interleaved_mono(&converted, channels);
                },
                err_fn,
                None,
            ),
            _ => return Err("Unsupported microphone sample format".to_string()),
        }
        .map_err(|e| format!("Failed opening microphone stream: {e}"))?;

        stream
            .play()
            .map_err(|e| format!("Failed starting microphone stream: {e}"))?;
        Ok((stream, src_rate, consumer))
    }

    fn resolve_failover_device(excluded: &[String]) -> Option<(cpal::Device, String)> {
        let (mut entries, clamshell_closed) = enumerate_cpal_inputs();
        let candidates: Vec<CandidateInputDevice> = entries.iter().map(|(_, c, _)| c.clone()).collect();
        let idx = choose_failover_input_device_index(&candidates, excluded, clamshell_closed)?;
        let (dev, cand, _) = entries.swap_remove(idx);
        Some((dev, cand.name))
    }

    struct ActiveMicSession {
        stop: Arc<AtomicBool>,
        muted: Arc<AtomicBool>,
        rms_bits: Arc<AtomicU32>,
        peak_rms_bits: Arc<AtomicU32>,
        non_zero_seen: Arc<AtomicBool>,
        started_ms: AtomicU64,
        worker: Option<JoinHandle<Result<MicCaptureSummary, String>>>,
    }

    static SESSION: OnceLock<Mutex<Option<ActiveMicSession>>> = OnceLock::new();
    fn slot() -> &'static Mutex<Option<ActiveMicSession>> {
        SESSION.get_or_init(|| Mutex::new(None))
    }

    pub fn list_devices() -> Vec<AudioInputDeviceInfo> {
        let (entries, clamshell_closed) = enumerate_cpal_inputs();
        entries
            .into_iter()
            .map(|(_, cand, label)| AudioInputDeviceInfo {
                id: cand.name.clone(),
                name: cand.name,
                is_default: cand.is_default,
                transport: label.to_string(),
                clamshell_muted: clamshell_closed && cand.transport == InputTransportKind::BuiltIn,
            })
            .collect()
    }

    pub fn start_capture(output_path: PathBuf, device_name: Option<String>) -> Result<(), String> {
        if let Ok(guard) = slot().lock() {
            if guard.is_some() {
                return Err("A microphone recording is already active.".to_string());
            }
        }
        let allow_failover = device_name.as_deref().map(str::trim).filter(|s| !s.is_empty()).is_none();
        let (initial_device, initial_name) = resolve_input_device(device_name.as_deref())?;

        let stop = Arc::new(AtomicBool::new(false));
        let muted = Arc::new(AtomicBool::new(false));
        let rms_bits = Arc::new(AtomicU32::new(0));
        let peak_rms_bits = Arc::new(AtomicU32::new(0));
        let non_zero_seen = Arc::new(AtomicBool::new(false));

        let stop_w = Arc::clone(&stop);
        let muted_w = Arc::clone(&muted);
        let rms_w = Arc::clone(&rms_bits);
        let peak_w = Arc::clone(&peak_rms_bits);
        let nz_w = Arc::clone(&non_zero_seen);

        let (ready_tx, ready_rx) = std::sync::mpsc::sync_channel::<Result<(), String>>(1);

        let worker = thread::Builder::new()
            .name("lilka-mic-capture".into())
            .spawn(move || -> Result<MicCaptureSummary, String> {
                let (initial_stream, mut src_rate, mut consumer) =
                    match open_cpal_stream(&initial_device, "lilka-mic") {
                        Ok(opened) => opened,
                        Err(msg) => {
                            let _ = ready_tx.send(Err(msg.clone()));
                            return Err(msg);
                        }
                    };
                let mut stream = Some(initial_stream);
                let _ = ready_tx.send(Ok(()));

                let mut active_name = initial_name;
                let mut tried_names = vec![active_name.clone()];
                let mut opened_at = Instant::now();
                let mut failover_exhausted = false;
                let mut collected_raw: Vec<f32> = Vec::with_capacity(src_rate as usize * 15);
                let mut raw_buf: Vec<f32> = Vec::with_capacity(4096);
                let drain = |consumer: &SampleConsumer,
                             raw_buf: &mut Vec<f32>,
                             collected: &mut Vec<f32>| {
                    raw_buf.clear();
                    if consumer.drain_into(raw_buf) == 0 {
                        return;
                    }
                    if muted_w.load(Ordering::Relaxed) {
                        raw_buf.fill(0.0);
                    }
                    let rms = compute_rms(raw_buf);
                    rms_w.store(rms.to_bits(), Ordering::Relaxed);
                    let prev_peak = f32::from_bits(peak_w.load(Ordering::Relaxed));
                    if rms > prev_peak {
                        peak_w.store(rms.to_bits(), Ordering::Relaxed);
                    }
                    if rms > 1e-6 {
                        nz_w.store(true, Ordering::Relaxed);
                    }
                    collected.extend_from_slice(raw_buf);
                };

                while !stop_w.load(Ordering::Acquire) {
                    drain(&consumer, &mut raw_buf, &mut collected_raw);
                    if allow_failover
                        && !failover_exhausted
                        && !muted_w.load(Ordering::Relaxed)
                        && !nz_w.load(Ordering::Relaxed)
                        && opened_at.elapsed() >= Duration::from_millis(SILENCE_FAILOVER_MS)
                    {
                        if let Some((next_dev, next_name)) = resolve_failover_device(&tried_names) {
                            stream = None;
                            match open_cpal_stream(&next_dev, "lilka-mic") {
                                Ok((next_stream, next_rate, next_cons)) => {
                                    eprintln!(
                                        "[lilka-mic] digital silence on '{active_name}', switching to '{next_name}'"
                                    );
                                    stream = Some(next_stream);
                                    src_rate = next_rate;
                                    consumer = next_cons;
                                    active_name = next_name.clone();
                                    tried_names.push(next_name);
                                    collected_raw.clear();
                                    opened_at = Instant::now();
                                }
                                Err(_) => {
                                    tried_names.push(next_name);
                                    opened_at = Instant::now();
                                    if let Ok(reopened) = open_cpal_stream(&initial_device, "lilka-mic") {
                                        stream = Some(reopened.0);
                                        src_rate = reopened.1;
                                        consumer = reopened.2;
                                    } else {
                                        break;
                                    }
                                }
                            }
                        } else {
                            failover_exhausted = true;
                        }
                    }
                    thread::sleep(Duration::from_millis(20));
                }
                drop(stream);
                drain(&consumer, &mut raw_buf, &mut collected_raw);

                // Resample once across the entire continuous buffer (zero chunk-boundary drops/clicks).
                let collected_16k = resample_mono(&collected_raw, src_rate, TARGET_SAMPLE_RATE);
                write_pcm16_wav(&output_path, &collected_16k, TARGET_SAMPLE_RATE)?;
                let duration_ms =
                    (collected_16k.len() as u64 * 1000) / u64::from(TARGET_SAMPLE_RATE);
                Ok(MicCaptureSummary {
                    output_path: output_path.to_string_lossy().into_owned(),
                    duration_ms,
                    sample_count: collected_16k.len(),
                    digital_silence: !nz_w.load(Ordering::Relaxed),
                    peak_rms: f32::from_bits(peak_w.load(Ordering::Relaxed)),
                    device_name: active_name,
                })
            })
            .map_err(|e| format!("Failed spawning mic capture thread: {e}"))?;

        ready_rx
            .recv_timeout(Duration::from_secs(3))
            .map_err(|_| "Timed out opening microphone".to_string())??;

        let now_ms = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        if let Ok(mut guard) = slot().lock() {
            *guard = Some(ActiveMicSession {
                stop,
                muted,
                rms_bits,
                peak_rms_bits,
                non_zero_seen,
                started_ms: AtomicU64::new(now_ms),
                worker: Some(worker),
            });
        }
        Ok(())
    }

    pub fn stop_capture() -> Result<MicCaptureSummary, String> {
        let mut session = slot()
            .lock()
            .map_err(|_| "Mic session mutex poisoned".to_string())?
            .take()
            .ok_or_else(|| "No active microphone capture".to_string())?;
        session.stop.store(true, Ordering::Release);
        let handle = session
            .worker
            .take()
            .ok_or_else(|| "Missing mic worker thread".to_string())?;
        handle
            .join()
            .map_err(|_| "Mic capture thread panicked".to_string())?
    }

    pub fn set_muted(muted: bool) {
        if let Ok(guard) = slot().lock() {
            if let Some(session) = guard.as_ref() {
                session.muted.store(muted, Ordering::Release);
            }
        }
    }

    pub fn current_rms() -> f32 {
        if let Ok(guard) = slot().lock() {
            if let Some(session) = guard.as_ref() {
                let _ = (&session.peak_rms_bits, &session.non_zero_seen, &session.started_ms);
                return f32::from_bits(session.rms_bits.load(Ordering::Relaxed));
            }
        }
        if let Ok(guard) = vad_slot().lock() {
            if let Some(session) = guard.as_ref() {
                return f32::from_bits(session.rms_bits.load(Ordering::Relaxed));
            }
        }
        0.0
    }

    struct ActiveVadSession {
        stop: Arc<AtomicBool>,
        ducked: Arc<AtomicBool>,
        rms_bits: Arc<AtomicU32>,
        events: Arc<Mutex<VecDeque<MicVadEvent>>>,
        worker: Option<JoinHandle<()>>,
    }

    static VAD_SESSION: OnceLock<Mutex<Option<ActiveVadSession>>> = OnceLock::new();
    fn vad_slot() -> &'static Mutex<Option<ActiveVadSession>> {
        VAD_SESSION.get_or_init(|| Mutex::new(None))
    }

    fn now_epoch_ms() -> u64 {
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0)
    }

    fn push_vad_event(queue: &Mutex<VecDeque<MicVadEvent>>, event: MicVadEvent) {
        if let Ok(mut q) = queue.lock() {
            if q.len() >= VAD_EVENT_QUEUE_CAP {
                // Prefer dropping the oldest chunk over lifecycle events when backpressured.
                if let Some(pos) = q.iter().position(|e| e.kind == "speech_chunk") {
                    q.remove(pos);
                } else {
                    q.pop_front();
                }
            }
            q.push_back(event);
        }
    }

    pub fn start_vad_stream(
        output_dir: PathBuf,
        device_name: Option<String>,
        silence_ms: u64,
        threshold_rms: f32,
    ) -> Result<(), String> {
        stop_vad_stream();
        std::fs::create_dir_all(&output_dir)
            .map_err(|e| format!("Failed creating VAD output dir: {e}"))?;

        let allow_failover = device_name.as_deref().map(str::trim).filter(|s| !s.is_empty()).is_none();
        let (initial_device, initial_name) = resolve_input_device(device_name.as_deref())?;

        let stop = Arc::new(AtomicBool::new(false));
        let ducked = Arc::new(AtomicBool::new(false));
        let rms_bits = Arc::new(AtomicU32::new(0));
        let events: Arc<Mutex<VecDeque<MicVadEvent>>> =
            Arc::new(Mutex::new(VecDeque::with_capacity(64)));

        let stop_w = Arc::clone(&stop);
        let ducked_w = Arc::clone(&ducked);
        let rms_w = Arc::clone(&rms_bits);
        let events_w = Arc::clone(&events);

        let (ready_tx, ready_rx) = std::sync::mpsc::sync_channel::<Result<(), String>>(1);

        let worker = thread::Builder::new()
            .name("lilka-mic-vad".into())
            .spawn(move || {
                let (initial_stream, mut src_rate, mut consumer) =
                    match open_cpal_stream(&initial_device, "lilka-mic-vad") {
                        Ok(opened) => opened,
                        Err(msg) => {
                            let _ = ready_tx.send(Err(msg));
                            return;
                        }
                    };
                let mut stream = Some(initial_stream);
                let _ = ready_tx.send(Ok(()));

                let mut active_name = initial_name;
                let mut tried_names = vec![active_name.clone()];
                let mut opened_at = Instant::now();
                let mut failover_exhausted = false;
                let mut non_zero_seen = false;
                let mut vad = AdaptiveVadStateMachine::new(silence_ms, threshold_rms);
                let mut raw_buf: Vec<f32> = Vec::with_capacity(4096);
                let mut pending_raw: Vec<f32> = Vec::with_capacity(4096);
                let mut pending_16k: Vec<f32> = Vec::with_capacity(VAD_FRAME_SAMPLES * 4);
                let mut utterance_id: u64 = 0;

                let handle_signal = |sig: VadSignal,
                                     utterance_id: &mut u64,
                                     output_dir: &Path,
                                     events_q: &Mutex<VecDeque<MicVadEvent>>| {
                    match sig {
                        VadSignal::SpeechStart { timestamp_ms, rms } => {
                            *utterance_id = utterance_id.saturating_add(1);
                            push_vad_event(
                                events_q,
                                MicVadEvent {
                                    kind: "speech_start".to_string(),
                                    utterance_id: *utterance_id,
                                    timestamp_ms,
                                    rms,
                                    pcm16_base64: None,
                                    sample_rate: None,
                                    audio_path: None,
                                    duration_ms: None,
                                },
                            );
                        }
                        VadSignal::SpeechChunk {
                            samples,
                            timestamp_ms,
                            rms,
                        } => {
                            let pcm = pcm16_le_bytes(&samples);
                            push_vad_event(
                                events_q,
                                MicVadEvent {
                                    kind: "speech_chunk".to_string(),
                                    utterance_id: *utterance_id,
                                    timestamp_ms,
                                    rms,
                                    pcm16_base64: Some(encode_base64(&pcm)),
                                    sample_rate: Some(TARGET_SAMPLE_RATE),
                                    audio_path: None,
                                    duration_ms: None,
                                },
                            );
                        }
                        VadSignal::SpeechEnd {
                            samples,
                            duration_ms,
                            timestamp_ms,
                            peak_rms,
                        } => {
                            let wav_path = output_dir.join(format!(
                                "handoff-utterance-{}-{}.wav",
                                *utterance_id, timestamp_ms
                            ));
                            let audio_path =
                                match write_pcm16_wav(&wav_path, &samples, TARGET_SAMPLE_RATE) {
                                    Ok(()) => Some(wav_path.to_string_lossy().into_owned()),
                                    Err(err) => {
                                        eprintln!("[lilka-mic-vad] failed writing WAV: {err}");
                                        None
                                    }
                                };
                            push_vad_event(
                                events_q,
                                MicVadEvent {
                                    kind: "speech_end".to_string(),
                                    utterance_id: *utterance_id,
                                    timestamp_ms,
                                    rms: peak_rms,
                                    pcm16_base64: None,
                                    sample_rate: Some(TARGET_SAMPLE_RATE),
                                    audio_path,
                                    duration_ms: Some(duration_ms),
                                },
                            );
                        }
                    }
                };

                while !stop_w.load(Ordering::Acquire) {
                    vad.set_ducked(ducked_w.load(Ordering::Acquire));
                    raw_buf.clear();
                    if consumer.drain_into(&mut raw_buf) > 0 {
                        let rms = compute_rms(&raw_buf);
                        if rms > 1e-6 {
                            non_zero_seen = true;
                        }
                        rms_w.store(rms.to_bits(), Ordering::Relaxed);
                        pending_raw.extend_from_slice(&raw_buf);
                        let resampled =
                            drain_resampled_blocks(&mut pending_raw, src_rate, TARGET_SAMPLE_RATE);
                        pending_16k.extend_from_slice(&resampled);

                        let mut offset = 0;
                        while offset + VAD_FRAME_SAMPLES <= pending_16k.len() {
                            let frame = &pending_16k[offset..offset + VAD_FRAME_SAMPLES];
                            let signals = vad.push_frame(frame, now_epoch_ms());
                            for sig in signals {
                                handle_signal(sig, &mut utterance_id, &output_dir, &events_w);
                            }
                            offset += VAD_FRAME_SAMPLES;
                        }
                        if offset > 0 {
                            pending_16k.drain(0..offset);
                        }
                    }
                    if allow_failover
                        && !failover_exhausted
                        && !non_zero_seen
                        && opened_at.elapsed() >= Duration::from_millis(SILENCE_FAILOVER_MS)
                    {
                        if let Some((next_dev, next_name)) = resolve_failover_device(&tried_names) {
                            stream = None;
                            match open_cpal_stream(&next_dev, "lilka-mic-vad") {
                                Ok((next_stream, next_rate, next_cons)) => {
                                    eprintln!(
                                        "[lilka-mic-vad] digital silence on '{active_name}', switching to '{next_name}'"
                                    );
                                    stream = Some(next_stream);
                                    src_rate = next_rate;
                                    consumer = next_cons;
                                    active_name = next_name.clone();
                                    tried_names.push(next_name);
                                    pending_raw.clear();
                                    pending_16k.clear();
                                    opened_at = Instant::now();
                                }
                                Err(_) => {
                                    tried_names.push(next_name);
                                    opened_at = Instant::now();
                                    if let Ok(reopened) =
                                        open_cpal_stream(&initial_device, "lilka-mic-vad")
                                    {
                                        stream = Some(reopened.0);
                                        src_rate = reopened.1;
                                        consumer = reopened.2;
                                    } else {
                                        break;
                                    }
                                }
                            }
                        } else {
                            failover_exhausted = true;
                        }
                    }
                    thread::sleep(Duration::from_millis(16));
                }

                drop(stream);
                if let Some(sig) = vad.flush(now_epoch_ms()) {
                    handle_signal(sig, &mut utterance_id, &output_dir, &events_w);
                }
            })
            .map_err(|e| format!("Failed spawning VAD mic thread: {e}"))?;

        ready_rx
            .recv_timeout(Duration::from_secs(3))
            .map_err(|_| "Timed out opening VAD microphone".to_string())??;

        if let Ok(mut guard) = vad_slot().lock() {
            *guard = Some(ActiveVadSession {
                stop,
                ducked,
                rms_bits,
                events,
                worker: Some(worker),
            });
        }
        Ok(())
    }

    pub fn drain_vad_events() -> Vec<MicVadEvent> {
        let mut out = Vec::new();
        if let Ok(guard) = vad_slot().lock() {
            if let Some(session) = guard.as_ref() {
                if let Ok(mut q) = session.events.lock() {
                    while let Some(ev) = q.pop_front() {
                        out.push(ev);
                    }
                }
            }
        }
        out
    }

    pub fn set_vad_ducked(ducked: bool) {
        if let Ok(guard) = vad_slot().lock() {
            if let Some(session) = guard.as_ref() {
                session.ducked.store(ducked, Ordering::Release);
            }
        }
    }

    pub fn stop_vad_stream() {
        let session = vad_slot().lock().ok().and_then(|mut guard| guard.take());
        if let Some(mut s) = session {
            s.stop.store(true, Ordering::Release);
            if let Some(handle) = s.worker.take() {
                let _ = handle.join();
            }
        }
    }
}

pub fn list_audio_inputs() -> Vec<AudioInputDeviceInfo> {
    #[cfg(target_os = "macos")]
    {
        macos_mic::list_devices()
    }
    #[cfg(not(target_os = "macos"))]
    {
        Vec::new()
    }
}

pub fn start_mic_capture(output_path: &Path, device_name: Option<String>) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        macos_mic::start_capture(output_path.to_path_buf(), device_name)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (output_path, device_name);
        Err("Microphone capture is only supported on macOS.".to_string())
    }
}

pub fn stop_mic_capture() -> Result<MicCaptureSummary, String> {
    #[cfg(target_os = "macos")]
    {
        macos_mic::stop_capture()
    }
    #[cfg(not(target_os = "macos"))]
    {
        Err("Microphone capture is only supported on macOS.".to_string())
    }
}

pub fn set_mic_muted(muted: bool) {
    #[cfg(target_os = "macos")]
    macos_mic::set_muted(muted);
    #[cfg(not(target_os = "macos"))]
    let _ = muted;
}

pub fn current_mic_rms() -> f32 {
    #[cfg(target_os = "macos")]
    {
        macos_mic::current_rms()
    }
    #[cfg(not(target_os = "macos"))]
    {
        0.0
    }
}

pub fn start_mic_vad_stream(
    output_dir: &Path,
    device_name: Option<String>,
    silence_ms: u64,
    threshold_rms: f32,
) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        macos_mic::start_vad_stream(output_dir.to_path_buf(), device_name, silence_ms, threshold_rms)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (output_dir, device_name, silence_ms, threshold_rms);
        Err("Streaming VAD microphone capture is only supported on macOS.".to_string())
    }
}

pub fn drain_mic_vad_events() -> Vec<MicVadEvent> {
    #[cfg(target_os = "macos")]
    {
        macos_mic::drain_vad_events()
    }
    #[cfg(not(target_os = "macos"))]
    {
        Vec::new()
    }
}

pub fn set_mic_vad_ducked(ducked: bool) {
    #[cfg(target_os = "macos")]
    macos_mic::set_vad_ducked(ducked);
    #[cfg(not(target_os = "macos"))]
    let _ = ducked;
}

pub fn stop_mic_vad_stream() {
    #[cfg(target_os = "macos")]
    macos_mic::stop_vad_stream();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resamples_48k_to_16k_and_writes_valid_wav_header() {
        let src: Vec<f32> = (0..480).map(|i| (i as f32 / 480.0) * 0.5).collect();
        let resampled = resample_mono(&src, 48_000, 16_000);
        assert_eq!(resampled.len(), 160);
        assert!(compute_rms(&resampled) > 0.1);

        let dir = std::env::temp_dir().join(format!("lilka-wav-test-{}", std::process::id()));
        let wav = dir.join("sample.wav");
        write_pcm16_wav(&wav, &resampled, 16_000).unwrap();
        let bytes = std::fs::read(&wav).unwrap();
        assert_eq!(&bytes[0..4], b"RIFF");
        assert_eq!(&bytes[8..12], b"WAVE");
        assert_eq!(bytes.len(), 44 + 160 * 2);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn adaptive_vad_detects_speech_onset_chunks_and_endpoint() {
        let mut vad = AdaptiveVadStateMachine::new(160, 0.02);
        let quiet = vec![0.001f32; VAD_FRAME_SAMPLES];
        let speech = vec![0.12f32; VAD_FRAME_SAMPLES];

        // Quiet background frames produce no events.
        for i in 0..5 {
            assert!(vad.push_frame(&quiet, i * 32).is_empty());
        }
        assert!(!vad.in_speech());

        // Single loud pop frame does not trigger onset (needs 2 consecutive frames).
        assert!(vad.push_frame(&speech, 200).is_empty());
        assert!(!vad.in_speech());

        // Second consecutive speech frame triggers SpeechStart + pre-roll SpeechChunk.
        let start_events = vad.push_frame(&speech, 232);
        assert!(vad.in_speech());
        assert!(matches!(start_events[0], VadSignal::SpeechStart { .. }));
        assert!(matches!(start_events[1], VadSignal::SpeechChunk { .. }));

        // Another active frame emits SpeechChunk.
        let mid_events = vad.push_frame(&speech, 264);
        assert_eq!(mid_events.len(), 1);
        assert!(matches!(mid_events[0], VadSignal::SpeechChunk { .. }));

        // 5 quiet frames (5 * 32ms = 160ms) trigger SpeechEnd.
        let mut ended = false;
        for i in 0..5 {
            let evs = vad.push_frame(&quiet, 300 + i * 32);
            if let Some(VadSignal::SpeechEnd {
                samples,
                duration_ms,
                peak_rms,
                ..
            }) = evs.into_iter().find(|e| matches!(e, VadSignal::SpeechEnd { .. }))
            {
                assert!(samples.len() >= VAD_FRAME_SAMPLES * 5);
                assert!(duration_ms >= 160);
                assert!(peak_rms >= 0.11);
                ended = true;
            }
        }
        assert!(ended, "expected SpeechEnd after silence hangtime");
        assert!(!vad.in_speech());
    }

    #[test]
    fn adaptive_vad_ducking_suppresses_tts_echo_but_allows_strong_barge_in() {
        let mut vad = AdaptiveVadStateMachine::new(160, 0.02);
        vad.set_ducked(true);
        assert!(vad.is_ducked());

        // Moderate TTS bleed (~2x threshold = 0.04) is ignored while ducked (< 3x = 0.06).
        let tts_bleed = vec![0.04f32; VAD_FRAME_SAMPLES];
        for i in 0..6 {
            assert!(vad.push_frame(&tts_bleed, i * 32).is_empty());
        }
        assert!(!vad.in_speech());

        // Strong human barge-in (>= 3x threshold = 0.08) triggers SpeechStart even while ducked.
        let barge_in = vec![0.085f32; VAD_FRAME_SAMPLES];
        assert!(vad.push_frame(&barge_in, 250).is_empty());
        let events = vad.push_frame(&barge_in, 282);
        assert!(vad.in_speech());
        assert!(matches!(events.first(), Some(VadSignal::SpeechStart { .. })));
    }

    #[test]
    fn base64_encodes_rfc4648_vectors() {
        assert_eq!(encode_base64(b""), "");
        assert_eq!(encode_base64(b"f"), "Zg==");
        assert_eq!(encode_base64(b"fo"), "Zm8=");
        assert_eq!(encode_base64(b"foo"), "Zm9v");
        assert_eq!(encode_base64(b"foobar"), "Zm9vYmFy");
    }

    #[test]
    fn clamshell_closed_skips_builtin_and_virtual_mics_for_usb_mic() {
        let devices = vec![
            CandidateInputDevice {
                name: "Background Music".to_string(),
                is_default: false,
                transport: InputTransportKind::Virtual,
            },
            CandidateInputDevice {
                name: "Microfone (MacBook Pro)".to_string(),
                is_default: true,
                transport: InputTransportKind::BuiltIn,
            },
            CandidateInputDevice {
                name: "Logitech BRIO".to_string(),
                is_default: false,
                transport: InputTransportKind::ExternalPhysical,
            },
        ];

        // Lid open -> respects macOS default (Built-in).
        assert_eq!(choose_best_input_device_index(&devices, None, false), Some(1));
        // Lid closed -> automatically skips hardware-disconnected built-in and virtual loopback, picks USB mic.
        assert_eq!(choose_best_input_device_index(&devices, None, true), Some(2));
        // Explicit preference is always respected.
        assert_eq!(
            choose_best_input_device_index(&devices, Some("Microfone (MacBook Pro)"), true),
            Some(1)
        );
        // Runtime digital-silence failover skips silent virtual default and jumps straight to external physical mic.
        assert_eq!(
            choose_failover_input_device_index(
                &devices,
                &["Background Music".to_string()],
                true
            ),
            Some(2)
        );
    }

    #[test]
    fn streaming_block_resampler_preserves_exact_sample_count_across_512_frame_chunks() {
        // 3 chunks of 512 frames at 48 kHz = 1536 input frames -> exactly 512 output frames at 16 kHz.
        let mut pending = Vec::new();
        let mut out = Vec::new();
        for _ in 0..3 {
            pending.extend(std::iter::repeat_n(0.25f32, 512));
            out.extend(drain_resampled_blocks(&mut pending, 48_000, 16_000));
        }
        assert!(pending.is_empty());
        assert_eq!(out.len(), 512);
        assert!(out.iter().all(|&s| (s - 0.25).abs() < 1e-5));
    }
}
