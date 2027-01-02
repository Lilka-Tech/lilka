//! CoreAudio Process Tap (macOS 14.2+) for isolated per-app/window or system-minus-self audio
//! capture, plus synchronized dual-track WAV recording (`mic.wav` + `source.wav`).
//! Adapted from anomalyco/hex `src/meeting/macos/tap.rs` (MIT License, Copyright (c) 2026 Christopher Langton).

use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessTapOptions {
    /// "app" | "pid" | "system"
    pub scope: String,
    pub bundle_id: Option<String>,
    pub pid: Option<i32>,
    pub mic_device_name: Option<String>,
    pub mic_output_path: String,
    pub source_output_path: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DualTrackStatus {
    pub active: bool,
    pub paused: bool,
    pub mic_muted: bool,
    pub mic_rms: f32,
    pub source_rms: f32,
    pub elapsed_ms: u64,
    pub source_silence_warning: bool,
    pub mic_silence_warning: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DualTrackSummary {
    pub mic_output_path: String,
    pub source_output_path: String,
    pub duration_ms: u64,
    pub mic_samples: usize,
    pub source_samples: usize,
    pub source_dropped_samples: u64,
    pub mic_digital_silence: bool,
    pub source_digital_silence: bool,
}

#[cfg(target_os = "macos")]
mod macos_process_tap {
    use super::*;
    use crate::audio_mic::{
        compute_rms, macos_mic::resolve_input_device, resample_mono, write_pcm16_wav,
        TARGET_SAMPLE_RATE,
    };
    use crate::audio_ring::{sample_ring, SampleConsumer};
    use crate::coreaudio_watch::process_objects_for_target;
    use block2::RcBlock;
    use cpal::traits::{DeviceTrait, StreamTrait};
    use objc2::rc::Retained;
    use objc2::AnyThread;
    use objc2_core_audio::{
        kAudioHardwarePropertyTranslatePIDToProcessObject, kAudioObjectPropertyElementMain,
        kAudioObjectPropertyScopeGlobal, kAudioObjectSystemObject, kAudioTapPropertyFormat,
        AudioDeviceCreateIOProcIDWithBlock, AudioDeviceDestroyIOProcID, AudioDeviceIOProcID,
        AudioDeviceStart, AudioDeviceStop, AudioHardwareCreateAggregateDevice,
        AudioHardwareCreateProcessTap, AudioHardwareDestroyAggregateDevice,
        AudioHardwareDestroyProcessTap, AudioObjectGetPropertyData, AudioObjectID,
        AudioObjectPropertyAddress, CATapDescription, CATapMuteBehavior,
    };
    use objc2_core_audio_types::{
        kAudioFormatFlagIsFloat, kAudioFormatFlagIsNonInterleaved, AudioBufferList,
        AudioStreamBasicDescription, AudioTimeStamp,
    };
    use objc2_core_foundation::{CFDictionary, CFMutableDictionary, CFRetained};
    use objc2_foundation::{NSArray, NSDictionary, NSNumber, NSString};
    use std::ffi::c_void;
    use std::mem::size_of;
    use std::path::PathBuf;
    use std::ptr::NonNull;
    use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
    use std::sync::{Arc, Mutex, OnceLock};
    use std::thread::{self, JoinHandle};
    use std::time::{Duration, Instant};

    struct LiveTap {
        tap_id: AudioObjectID,
        aggregate_id: AudioObjectID,
        io_proc: AudioDeviceIOProcID,
    }

    impl Drop for LiveTap {
        fn drop(&mut self) {
            unsafe {
                if self.aggregate_id != 0 {
                    if self.io_proc.is_some() {
                        AudioDeviceStop(self.aggregate_id, self.io_proc);
                        AudioDeviceDestroyIOProcID(self.aggregate_id, self.io_proc);
                    }
                    AudioHardwareDestroyAggregateDevice(self.aggregate_id);
                }
                if self.tap_id != 0 {
                    AudioHardwareDestroyProcessTap(self.tap_id);
                }
            }
        }
    }

    fn own_process_object() -> Option<AudioObjectID> {
        let mut pid = std::process::id() as i32;
        let mut object: AudioObjectID = 0;
        let mut size = size_of::<AudioObjectID>() as u32;
        let address = AudioObjectPropertyAddress {
            mSelector: kAudioHardwarePropertyTranslatePIDToProcessObject,
            mScope: kAudioObjectPropertyScopeGlobal,
            mElement: kAudioObjectPropertyElementMain,
        };
        let status = unsafe {
            AudioObjectGetPropertyData(
                kAudioObjectSystemObject as AudioObjectID,
                NonNull::from(&address),
                size_of::<i32>() as u32,
                (&mut pid as *mut i32).cast::<c_void>(),
                NonNull::from(&mut size),
                NonNull::from(&mut object).cast::<c_void>(),
            )
        };
        (status == 0 && object != 0).then_some(object)
    }

    fn tap_format(tap_id: AudioObjectID) -> Result<AudioStreamBasicDescription, String> {
        let address = AudioObjectPropertyAddress {
            mSelector: kAudioTapPropertyFormat,
            mScope: kAudioObjectPropertyScopeGlobal,
            mElement: kAudioObjectPropertyElementMain,
        };
        let mut format: AudioStreamBasicDescription = unsafe { std::mem::zeroed() };
        let mut size = size_of::<AudioStreamBasicDescription>() as u32;
        let status = unsafe {
            AudioObjectGetPropertyData(
                tap_id,
                NonNull::from(&address),
                0,
                std::ptr::null(),
                NonNull::from(&mut size),
                NonNull::from(&mut format).cast::<c_void>(),
            )
        };
        if status != 0 {
            return Err(format!("Failed reading CoreAudio tap format (OSStatus {status})"));
        }
        Ok(format)
    }

    fn build_tap_description(
        scope: &str,
        bundle_id: Option<&str>,
        pid: Option<i32>,
    ) -> Result<Retained<CATapDescription>, String> {
        let desc = unsafe {
            if scope == "app" || scope == "pid" {
                let objects = process_objects_for_target(bundle_id, pid);
                if !objects.is_empty() {
                    let nums: Vec<Retained<NSNumber>> =
                        objects.iter().map(|&id| NSNumber::new_u32(id)).collect();
                    let arr = NSArray::from_retained_slice(&nums);
                    CATapDescription::initMonoMixdownOfProcesses(CATapDescription::alloc(), &arr)
                } else {
                    let excluded: Vec<Retained<NSNumber>> = own_process_object()
                        .map(|o| vec![NSNumber::new_u32(o)])
                        .unwrap_or_default();
                    let arr = NSArray::from_retained_slice(&excluded);
                    CATapDescription::initMonoGlobalTapButExcludeProcesses(
                        CATapDescription::alloc(),
                        &arr,
                    )
                }
            } else {
                let excluded: Vec<Retained<NSNumber>> = own_process_object()
                    .map(|o| vec![NSNumber::new_u32(o)])
                    .unwrap_or_default();
                let arr = NSArray::from_retained_slice(&excluded);
                CATapDescription::initMonoGlobalTapButExcludeProcesses(
                    CATapDescription::alloc(),
                    &arr,
                )
            }
        };
        unsafe {
            desc.setName(&NSString::from_str("Lilka Meeting Audio Tap"));
            desc.setPrivate(true);
            desc.setMuteBehavior(CATapMuteBehavior::Unmuted);
        }
        Ok(desc)
    }

    fn create_aggregate_for_tap(tap_uid: &NSString) -> Result<AudioObjectID, String> {
        static SEQ: AtomicU64 = AtomicU64::new(1);
        let agg_uid = format!(
            "com.lilka.app.process-tap.{}.{}",
            std::process::id(),
            SEQ.fetch_add(1, Ordering::Relaxed)
        );
        let tap_entry: Retained<NSDictionary<NSString, objc2::runtime::AnyObject>> = {
            let k_uid = NSString::from_str("uid");
            let k_drift = NSString::from_str("drift");
            let v_drift = NSNumber::new_bool(true);
            let keys: [&NSString; 2] = [&k_uid, &k_drift];
            let vals: [&objc2::runtime::AnyObject; 2] = [tap_uid.as_ref(), v_drift.as_ref()];
            NSDictionary::from_slices(&keys, &vals)
        };
        let tap_list = NSArray::from_retained_slice(&[tap_entry]);

        let agg_dict: Retained<NSDictionary<NSString, objc2::runtime::AnyObject>> = {
            let k_name = NSString::from_str("name");
            let k_uid = NSString::from_str("uid");
            let k_private = NSString::from_str("private");
            let k_stacked = NSString::from_str("stacked");
            let k_taps = NSString::from_str("taps");
            let k_tap_auto = NSString::from_str("tapautostart");

            let v_name = NSString::from_str("Lilka Meeting Tap");
            let v_uid = NSString::from_str(&agg_uid);
            let v_true = NSNumber::new_bool(true);
            let v_false = NSNumber::new_bool(false);
            let keys: [&NSString; 6] = [
                &k_name, &k_uid, &k_private, &k_stacked, &k_taps, &k_tap_auto,
            ];
            let vals: [&objc2::runtime::AnyObject; 6] = [
                v_name.as_ref(),
                v_uid.as_ref(),
                v_true.as_ref(),
                v_false.as_ref(),
                tap_list.as_ref(),
                v_true.as_ref(),
            ];
            NSDictionary::from_slices(&keys, &vals)
        };

        let cf_ptr = Retained::as_ptr(&agg_dict).cast::<CFDictionary>();
        let mut agg_id: AudioObjectID = 0;
        let _keep_type: Option<CFRetained<CFMutableDictionary>> = None;
        let status = unsafe {
            AudioHardwareCreateAggregateDevice(
                &*cf_ptr,
                NonNull::from(&mut agg_id),
            )
        };
        if status != 0 || agg_id == 0 {
            return Err(format!(
                "Failed creating private aggregate device for CoreAudio tap (OSStatus {status})"
            ));
        }
        Ok(agg_id)
    }

    fn open_tap(
        scope: &str,
        bundle_id: Option<&str>,
        pid: Option<i32>,
    ) -> Result<(LiveTap, u32, SampleConsumer), String> {
        let description = build_tap_description(scope, bundle_id, pid)?;
        let mut tap_id: AudioObjectID = 0;
        let status = unsafe { AudioHardwareCreateProcessTap(Some(&description), &mut tap_id) };
        if status != 0 || tap_id == 0 {
            return Err(format!(
                "Could not create CoreAudio process tap (OSStatus {status}). Grant System Audio Recording permission."
            ));
        }
        let format = tap_format(tap_id)?;
        if format.mFormatFlags & kAudioFormatFlagIsFloat == 0 || format.mBitsPerChannel != 32 {
            unsafe { AudioHardwareDestroyProcessTap(tap_id) };
            return Err("Unsupported CoreAudio tap format (expected 32-bit float)".to_string());
        }
        let rate = format.mSampleRate.round().max(8000.0) as u32;
        let tap_uid = unsafe { description.UUID() }.UUIDString();
        let aggregate_id = match create_aggregate_for_tap(&tap_uid) {
            Ok(id) => id,
            Err(err) => {
                unsafe { AudioHardwareDestroyProcessTap(tap_id) };
                return Err(err);
            }
        };

        let (producer, consumer) = sample_ring(rate);
        let channels = format.mChannelsPerFrame.max(1) as usize;
        let non_interleaved = (format.mFormatFlags & kAudioFormatFlagIsNonInterleaved) != 0;

        let block = RcBlock::new(
            move |_now: NonNull<AudioTimeStamp>,
                  input: NonNull<AudioBufferList>,
                  _input_time: NonNull<AudioTimeStamp>,
                  _output: NonNull<AudioBufferList>,
                  _output_time: NonNull<AudioTimeStamp>| {
                let _ = unsafe { producer.push_audio_buffer_list(input, channels, non_interleaved) };
            },
        );

        let mut io_proc: AudioDeviceIOProcID = None;
        let status = unsafe {
            AudioDeviceCreateIOProcIDWithBlock(
                NonNull::from(&mut io_proc),
                aggregate_id,
                None,
                RcBlock::as_ptr(&block),
            )
        };
        if status != 0 {
            unsafe {
                AudioHardwareDestroyAggregateDevice(aggregate_id);
                AudioHardwareDestroyProcessTap(tap_id);
            }
            return Err(format!("Failed attaching IOProc to tap (OSStatus {status})"));
        }

        let start_status = unsafe { AudioDeviceStart(aggregate_id, io_proc) };
        if start_status != 0 {
            unsafe {
                AudioDeviceDestroyIOProcID(aggregate_id, io_proc);
                AudioHardwareDestroyAggregateDevice(aggregate_id);
                AudioHardwareDestroyProcessTap(tap_id);
            }
            return Err(format!("Failed starting CoreAudio tap (OSStatus {start_status})"));
        }

        Ok((
            LiveTap {
                tap_id,
                aggregate_id,
                io_proc,
            },
            rate,
            consumer,
        ))
    }

    struct ActiveDualSession {
        stop: Arc<AtomicBool>,
        paused: Arc<AtomicBool>,
        mic_muted: Arc<AtomicBool>,
        mic_rms: Arc<AtomicU32>,
        source_rms: Arc<AtomicU32>,
        mic_silence_warn: Arc<AtomicBool>,
        source_silence_warn: Arc<AtomicBool>,
        started_at: Instant,
        worker: Option<JoinHandle<Result<DualTrackSummary, String>>>,
    }

    static DUAL_SLOT: OnceLock<Mutex<Option<ActiveDualSession>>> = OnceLock::new();
    fn dual_slot() -> &'static Mutex<Option<ActiveDualSession>> {
        DUAL_SLOT.get_or_init(|| Mutex::new(None))
    }

    pub fn start_dual_track(opts: ProcessTapOptions) -> Result<(), String> {
        if let Ok(guard) = dual_slot().lock() {
            if guard.is_some() {
                return Err("A dual-track meeting recording is already active.".to_string());
            }
        }
        let stop = Arc::new(AtomicBool::new(false));
        let paused = Arc::new(AtomicBool::new(false));
        let mic_muted = Arc::new(AtomicBool::new(false));
        let mic_rms = Arc::new(AtomicU32::new(0));
        let source_rms = Arc::new(AtomicU32::new(0));
        let mic_silence_warn = Arc::new(AtomicBool::new(false));
        let source_silence_warn = Arc::new(AtomicBool::new(false));

        let stop_w = Arc::clone(&stop);
        let paused_w = Arc::clone(&paused);
        let mic_muted_w = Arc::clone(&mic_muted);
        let mic_rms_w = Arc::clone(&mic_rms);
        let source_rms_w = Arc::clone(&source_rms);
        let mic_warn_w = Arc::clone(&mic_silence_warn);
        let src_warn_w = Arc::clone(&source_silence_warn);

        let (ready_tx, ready_rx) = std::sync::mpsc::sync_channel::<Result<(), String>>(1);

        let worker = thread::Builder::new()
            .name("lilka-dual-meeting".into())
            .spawn(move || -> Result<DualTrackSummary, String> {
                // Open system/app process tap
                let tap_res = open_tap(&opts.scope, opts.bundle_id.as_deref(), opts.pid);
                let (mut live_tap, mut tap_rate, mut tap_consumer) = match tap_res {
                    Ok(t) => (Some(t.0), t.1, Some(t.2)),
                    Err(err) => {
                        let _ = ready_tx.send(Err(err.clone()));
                        return Err(err);
                    }
                };

                // Open microphone input via cpal (clamshell-aware when system default is built-in)
                let mic_dev = resolve_input_device(opts.mic_device_name.as_deref())
                    .ok()
                    .map(|(dev, _)| dev);

                let (mic_stream, mic_rate, mic_consumer) = if let Some(dev) = mic_dev {
                    if let Ok(cfg) = dev.default_input_config() {
                        let rate = cfg.sample_rate().0;
                        let ch = cfg.channels() as usize;
                        let fmt = cfg.sample_format();
                        let sc: cpal::StreamConfig = cfg.into();
                        let (prod, cons) = sample_ring(rate);
                        let built = match fmt {
                            cpal::SampleFormat::F32 => dev.build_input_stream(
                                &sc,
                                move |data: &[f32], _| prod.push_interleaved_mono(data, ch),
                                |_| {},
                                None,
                            ),
                            cpal::SampleFormat::I16 => dev.build_input_stream(
                                &sc,
                                move |data: &[i16], _| {
                                    let f: Vec<f32> =
                                        data.iter().map(|&s| f32::from(s) / 32768.0).collect();
                                    prod.push_interleaved_mono(&f, ch);
                                },
                                |_| {},
                                None,
                            ),
                            _ => Err(cpal::BuildStreamError::StreamConfigNotSupported),
                        };
                        match built {
                            Ok(s) if s.play().is_ok() => (Some(s), rate, Some(cons)),
                            _ => (None, TARGET_SAMPLE_RATE, None),
                        }
                    } else {
                        (None, TARGET_SAMPLE_RATE, None)
                    }
                } else {
                    (None, TARGET_SAMPLE_RATE, None)
                };

                let _ = ready_tx.send(Ok(()));

                let mut mic_16k: Vec<f32> = Vec::with_capacity(TARGET_SAMPLE_RATE as usize * 60);
                let mut src_16k: Vec<f32> = Vec::with_capacity(TARGET_SAMPLE_RATE as usize * 60);
                let mut tmp = Vec::with_capacity(8192);
                let mut mic_any_nonzero = false;
                let mut src_any_nonzero = false;
                let mut src_last_nonzero = Instant::now();
                let mut mic_last_nonzero = Instant::now();
                let mut src_dropped: u64 = 0;

                while !stop_w.load(Ordering::Acquire) {
                    let is_paused = paused_w.load(Ordering::Relaxed);
                    let is_mic_muted = mic_muted_w.load(Ordering::Relaxed);

                    if let Some(ref cons) = mic_consumer {
                        tmp.clear();
                        if cons.drain_into(&mut tmp) > 0 {
                            if is_paused || is_mic_muted {
                                tmp.fill(0.0);
                            }
                            let rms = compute_rms(&tmp);
                            mic_rms_w.store(rms.to_bits(), Ordering::Relaxed);
                            if rms > 1e-6 {
                                mic_any_nonzero = true;
                                mic_last_nonzero = Instant::now();
                                mic_warn_w.store(false, Ordering::Relaxed);
                            } else if !is_paused
                                && !is_mic_muted
                                && mic_last_nonzero.elapsed() >= Duration::from_secs(15)
                            {
                                mic_warn_w.store(true, Ordering::Relaxed);
                            }
                            mic_16k.extend_from_slice(&resample_mono(
                                &tmp,
                                mic_rate,
                                TARGET_SAMPLE_RATE,
                            ));
                        }
                    }

                    if let Some(ref cons) = tap_consumer {
                        tmp.clear();
                        if cons.drain_into(&mut tmp) > 0 {
                            src_dropped = cons.dropped();
                            if is_paused {
                                tmp.fill(0.0);
                            }
                            let rms = compute_rms(&tmp);
                            source_rms_w.store(rms.to_bits(), Ordering::Relaxed);
                            if rms > 1e-6 {
                                src_any_nonzero = true;
                                src_last_nonzero = Instant::now();
                                src_warn_w.store(false, Ordering::Relaxed);
                            } else if !is_paused
                                && src_any_nonzero
                                && src_last_nonzero.elapsed() >= Duration::from_secs(15)
                            {
                                // Digital silence watchdog: reopen tap after output route changes.
                                src_warn_w.store(true, Ordering::Relaxed);
                                live_tap = None;
                                tap_consumer = None;
                                if let Ok((new_tap, new_rate, new_cons)) =
                                    open_tap(&opts.scope, opts.bundle_id.as_deref(), opts.pid)
                                {
                                    live_tap = Some(new_tap);
                                    tap_rate = new_rate;
                                    tap_consumer = Some(new_cons);
                                    src_last_nonzero = Instant::now();
                                }
                            }
                            src_16k.extend_from_slice(&resample_mono(
                                &tmp,
                                tap_rate,
                                TARGET_SAMPLE_RATE,
                            ));
                        }
                    }

                    thread::sleep(Duration::from_millis(25));
                }

                drop(mic_stream);
                drop(live_tap);

                let mic_path = PathBuf::from(&opts.mic_output_path);
                let src_path = PathBuf::from(&opts.source_output_path);
                write_pcm16_wav(&mic_path, &mic_16k, TARGET_SAMPLE_RATE)?;
                write_pcm16_wav(&src_path, &src_16k, TARGET_SAMPLE_RATE)?;

                let max_samples = mic_16k.len().max(src_16k.len());
                let duration_ms =
                    (max_samples as u64 * 1000) / u64::from(TARGET_SAMPLE_RATE);

                Ok(DualTrackSummary {
                    mic_output_path: opts.mic_output_path,
                    source_output_path: opts.source_output_path,
                    duration_ms,
                    mic_samples: mic_16k.len(),
                    source_samples: src_16k.len(),
                    source_dropped_samples: src_dropped,
                    mic_digital_silence: !mic_any_nonzero,
                    source_digital_silence: !src_any_nonzero,
                })
            })
            .map_err(|e| format!("Failed spawning dual-track thread: {e}"))?;

        ready_rx
            .recv_timeout(Duration::from_secs(4))
            .map_err(|_| "Timed out opening CoreAudio dual-track capture".to_string())??;

        if let Ok(mut guard) = dual_slot().lock() {
            *guard = Some(ActiveDualSession {
                stop,
                paused,
                mic_muted,
                mic_rms,
                source_rms,
                mic_silence_warn,
                source_silence_warn,
                started_at: Instant::now(),
                worker: Some(worker),
            });
        }
        Ok(())
    }

    pub fn stop_dual_track() -> Result<DualTrackSummary, String> {
        let mut session = dual_slot()
            .lock()
            .map_err(|_| "Dual-track mutex poisoned".to_string())?
            .take()
            .ok_or_else(|| "No active dual-track recording".to_string())?;
        session.stop.store(true, Ordering::Release);
        session
            .worker
            .take()
            .ok_or_else(|| "Missing dual-track worker".to_string())?
            .join()
            .map_err(|_| "Dual-track worker panicked".to_string())?
    }

    pub fn set_dual_controls(paused: Option<bool>, mic_muted: Option<bool>) {
        if let Ok(guard) = dual_slot().lock() {
            if let Some(session) = guard.as_ref() {
                if let Some(p) = paused {
                    session.paused.store(p, Ordering::Release);
                }
                if let Some(m) = mic_muted {
                    session.mic_muted.store(m, Ordering::Release);
                }
            }
        }
    }

    pub fn status() -> DualTrackStatus {
        if let Ok(guard) = dual_slot().lock() {
            if let Some(session) = guard.as_ref() {
                return DualTrackStatus {
                    active: true,
                    paused: session.paused.load(Ordering::Relaxed),
                    mic_muted: session.mic_muted.load(Ordering::Relaxed),
                    mic_rms: f32::from_bits(session.mic_rms.load(Ordering::Relaxed)),
                    source_rms: f32::from_bits(session.source_rms.load(Ordering::Relaxed)),
                    elapsed_ms: session.started_at.elapsed().as_millis() as u64,
                    source_silence_warning: session.source_silence_warn.load(Ordering::Relaxed),
                    mic_silence_warning: session.mic_silence_warn.load(Ordering::Relaxed),
                };
            }
        }
        DualTrackStatus {
            active: false,
            paused: false,
            mic_muted: false,
            mic_rms: 0.0,
            source_rms: 0.0,
            elapsed_ms: 0,
            source_silence_warning: false,
            mic_silence_warning: false,
        }
    }
}

pub fn start_dual_track_capture(opts: ProcessTapOptions) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        macos_process_tap::start_dual_track(opts)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = opts;
        Err("CoreAudio Process Tap is only supported on macOS.".to_string())
    }
}

pub fn stop_dual_track_capture() -> Result<DualTrackSummary, String> {
    #[cfg(target_os = "macos")]
    {
        macos_process_tap::stop_dual_track()
    }
    #[cfg(not(target_os = "macos"))]
    {
        Err("CoreAudio Process Tap is only supported on macOS.".to_string())
    }
}

pub fn set_dual_track_controls(paused: Option<bool>, mic_muted: Option<bool>) {
    #[cfg(target_os = "macos")]
    macos_process_tap::set_dual_controls(paused, mic_muted);
    #[cfg(not(target_os = "macos"))]
    let _ = (paused, mic_muted);
}

pub fn dual_track_status() -> DualTrackStatus {
    #[cfg(target_os = "macos")]
    {
        macos_process_tap::status()
    }
    #[cfg(not(target_os = "macos"))]
    {
        DualTrackStatus {
            active: false,
            paused: false,
            mic_muted: false,
            mic_rms: 0.0,
            source_rms: 0.0,
            elapsed_ms: 0,
            source_silence_warning: false,
            mic_silence_warning: false,
        }
    }
}
