export type StreamUpdateScheduler<T> = {
  schedule: (value: T) => void;
  scheduleLazy: (read: () => T) => void;
  cancel: () => void;
};

type FallbackTimer = ReturnType<typeof setTimeout>;

type StreamUpdateSchedulerOptions = {
  requestFrame?: (callback: FrameRequestCallback) => number;
  cancelFrame?: (id: number) => void;
  setFallback?: (callback: () => void, delayMs: number) => FallbackTimer;
  clearFallback?: (id: FallbackTimer) => void;
  fallbackDelayMs?: number;
};

/**
 * Coalesces rapid stream events to one visual update per frame while keeping a
 * timer fallback. Chromium may suspend requestAnimationFrame while a view is
 * occluded or the user navigates between app surfaces; the fallback prevents
 * the latest model output from remaining invisible until the next frame.
 */
export function createStreamUpdateScheduler<T>(commit: (value: T) => void, options: StreamUpdateSchedulerOptions = {}): StreamUpdateScheduler<T> {
  const requestFrame = options.requestFrame ?? requestAnimationFrame;
  const cancelFrame = options.cancelFrame ?? cancelAnimationFrame;
  const setFallback = options.setFallback ?? ((callback: () => void, delayMs: number) => setTimeout(callback, delayMs) as FallbackTimer);
  const clearFallback = options.clearFallback ?? clearTimeout;
  const fallbackDelayMs = options.fallbackDelayMs ?? 50;

  let latestValue: T | undefined;
  let latestReader: (() => T) | undefined;
  let hasValue = false;
  let frameId: number | null = null;
  let fallbackId: FallbackTimer | null = null;

  const flush = () => {
    if (frameId !== null) cancelFrame(frameId);
    if (fallbackId !== null) clearFallback(fallbackId);
    frameId = null;
    fallbackId = null;
    if (!hasValue) return;
    const read = latestReader;
    const pendingValue = latestValue;
    latestReader = undefined;
    latestValue = undefined;
    hasValue = false;
    const value = read ? read() : (pendingValue as T);
    commit(value);
  };

  return {
    schedule(value) {
      latestReader = undefined;
      latestValue = value;
      hasValue = true;
      if (frameId !== null || fallbackId !== null) return;
      frameId = requestFrame(flush);
      fallbackId = setFallback(flush, fallbackDelayMs);
    },
    scheduleLazy(read) {
      latestValue = undefined;
      latestReader = read;
      hasValue = true;
      if (frameId !== null || fallbackId !== null) return;
      frameId = requestFrame(flush);
      fallbackId = setFallback(flush, fallbackDelayMs);
    },
    cancel() {
      if (frameId !== null) cancelFrame(frameId);
      if (fallbackId !== null) clearFallback(fallbackId);
      frameId = null;
      fallbackId = null;
      latestValue = undefined;
      latestReader = undefined;
      hasValue = false;
    },
  };
}
