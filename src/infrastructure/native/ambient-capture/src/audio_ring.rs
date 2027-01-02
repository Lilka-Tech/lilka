//! Lock-free, allocation-free SPSC audio sample ring buffer for real-time audio callbacks.
//! Adapted from anomalyco/hex (MIT License, Copyright (c) 2026 Christopher Langton).

use std::cell::UnsafeCell;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::Arc;

const MIN_RING_CAPACITY: usize = 16_384;

struct SampleRing {
    storage: Box<[UnsafeCell<f32>]>,
    mask: usize,
    write: AtomicUsize,
    read: AtomicUsize,
    producing: AtomicBool,
    dropped: AtomicU64,
}

unsafe impl Sync for SampleRing {}

pub struct SampleProducer {
    ring: Arc<SampleRing>,
}

pub struct SampleConsumer {
    ring: Arc<SampleRing>,
}

pub fn sample_ring(sample_rate: u32) -> (SampleProducer, SampleConsumer) {
    let target = (sample_rate as usize)
        .saturating_mul(2)
        .max(MIN_RING_CAPACITY);
    sample_ring_with_capacity(target)
}

pub fn sample_ring_with_capacity(min_capacity: usize) -> (SampleProducer, SampleConsumer) {
    let capacity = min_capacity.max(2).next_power_of_two();
    let storage = (0..capacity)
        .map(|_| UnsafeCell::new(0.0_f32))
        .collect::<Vec<_>>()
        .into_boxed_slice();
    let ring = Arc::new(SampleRing {
        storage,
        mask: capacity - 1,
        write: AtomicUsize::new(0),
        read: AtomicUsize::new(0),
        producing: AtomicBool::new(false),
        dropped: AtomicU64::new(0),
    });
    (
        SampleProducer {
            ring: Arc::clone(&ring),
        },
        SampleConsumer { ring },
    )
}

struct ProducerGuard<'a>(&'a AtomicBool);
impl Drop for ProducerGuard<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}

impl SampleProducer {
    #[inline]
    fn write_frames(&self, count: usize, mut fill: impl FnMut(usize) -> f32) {
        if count == 0 {
            return;
        }
        if self.ring.producing.swap(true, Ordering::Acquire) {
            self.ring.dropped.fetch_add(count as u64, Ordering::Relaxed);
            return;
        }
        let _guard = ProducerGuard(&self.ring.producing);
        let capacity = self.ring.storage.len();
        let mask = self.ring.mask;
        let write = self.ring.write.load(Ordering::Relaxed);
        let read = self.ring.read.load(Ordering::Acquire);
        let used = write.wrapping_sub(read);
        let available = capacity.saturating_sub(used);
        let to_write = count.min(available);
        for index in 0..to_write {
            let slot = write.wrapping_add(index) & mask;
            unsafe {
                self.ring.storage[slot].get().write(fill(index));
            }
        }
        if to_write > 0 {
            self.ring
                .write
                .store(write.wrapping_add(to_write), Ordering::Release);
        }
        if to_write < count {
            self.ring
                .dropped
                .fetch_add((count - to_write) as u64, Ordering::Relaxed);
        }
    }

    pub fn push_slice(&self, samples: &[f32]) {
        self.write_frames(samples.len(), |index| samples[index]);
    }

    pub fn push_interleaved_mono(&self, samples: &[f32], channels: usize) {
        let channels = channels.max(1);
        let frames = samples.len() / channels;
        let inv = 1.0 / channels as f32;
        self.write_frames(frames, |frame| {
            let base = frame * channels;
            let mut sum = 0.0_f32;
            for ch in 0..channels {
                sum += samples[base + ch];
            }
            sum * inv
        });
    }

    #[cfg(target_os = "macos")]
    pub unsafe fn push_audio_buffer_list(
        &self,
        list: std::ptr::NonNull<objc2_core_audio_types::AudioBufferList>,
        channels: usize,
        non_interleaved: bool,
    ) -> bool {
        use objc2_core_audio_types::AudioBuffer;
        let list_ref = unsafe { list.as_ref() };
        let count = list_ref.mNumberBuffers as usize;
        let buffers: &[AudioBuffer] =
            unsafe { std::slice::from_raw_parts(list_ref.mBuffers.as_ptr(), count) };
        match buffers {
            [] => true,
            [buffer] => {
                if buffer.mData.is_null() {
                    return true;
                }
                let interleaved = (buffer.mNumberChannels as usize).max(1);
                let len = buffer.mDataByteSize as usize / std::mem::size_of::<f32>();
                let samples =
                    unsafe { std::slice::from_raw_parts(buffer.mData.cast::<f32>(), len) };
                if interleaved == 1 {
                    self.push_slice(samples);
                } else {
                    self.push_interleaved_mono(samples, interleaved);
                }
                true
            }
            many if non_interleaved || many.len() == channels => {
                let mut frames = usize::MAX;
                for buffer in many {
                    if buffer.mData.is_null() {
                        return false;
                    }
                    let len = buffer.mDataByteSize as usize / std::mem::size_of::<f32>();
                    frames = frames.min(len);
                }
                if frames == usize::MAX || frames == 0 {
                    return true;
                }
                let inv = 1.0 / many.len() as f32;
                self.write_frames(frames, |frame| {
                    let mut sum = 0.0_f32;
                    for buffer in many {
                        let ptr = buffer.mData.cast::<f32>();
                        sum += unsafe { *ptr.add(frame) };
                    }
                    sum * inv
                });
                true
            }
            _ => false,
        }
    }
}

impl SampleConsumer {
    pub fn drain_into(&self, out: &mut Vec<f32>) -> usize {
        let mask = self.ring.mask;
        let read = self.ring.read.load(Ordering::Relaxed);
        let write = self.ring.write.load(Ordering::Acquire);
        let available = write.wrapping_sub(read);
        if available == 0 {
            return 0;
        }
        out.reserve(available);
        for index in 0..available {
            let slot = read.wrapping_add(index) & mask;
            let sample = unsafe { self.ring.storage[slot].get().read() };
            out.push(sample);
        }
        self.ring
            .read
            .store(read.wrapping_add(available), Ordering::Release);
        available
    }

    pub fn dropped(&self) -> u64 {
        self.ring.dropped.load(Ordering::Relaxed)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn spsc_preserves_order_and_counts_overflow() {
        let (producer, consumer) = sample_ring_with_capacity(4);
        producer.push_slice(&[1.0, 2.0, 3.0, 4.0, 5.0]);
        assert_eq!(consumer.dropped(), 1);
        let mut out = Vec::new();
        assert_eq!(consumer.drain_into(&mut out), 4);
        assert_eq!(out, vec![1.0, 2.0, 3.0, 4.0]);
    }

    #[test]
    fn spsc_downmixes_interleaved_stereo() {
        let (producer, consumer) = sample_ring_with_capacity(8);
        producer.push_interleaved_mono(&[0.2, 0.6, -0.4, 0.4], 2);
        let mut out = Vec::new();
        consumer.drain_into(&mut out);
        assert_eq!(out.len(), 2);
        assert!((out[0] - 0.4).abs() < 1e-6);
        assert!(out[1].abs() < 1e-6);
    }
}
