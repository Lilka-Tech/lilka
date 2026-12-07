/** Finite deterministic Unicode diagnostic producer with awaited backpressure. */
const FRAME_BYTES = 4096;
const wait = (ms, signal) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(done, ms);
    function done() {
      signal?.removeEventListener('abort', abort);
      resolve();
    }
    function abort() {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      reject(signal.reason ?? Error('STDERR_CANCELLED'));
    }
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
  });
const write = async (stream, bytes, signal) => {
  signal?.throwIfAborted();
  if (stream.write(bytes)) return;
  await new Promise((resolve, reject) => {
    const clear = () => {
      stream.removeListener('drain', drain);
      stream.removeListener('error', error);
      signal?.removeEventListener('abort', abort);
    };
    const drain = () => {
      clear();
      resolve();
    };
    const error = (e) => {
      clear();
      reject(e);
    };
    const abort = () => {
      clear();
      reject(signal.reason ?? Error('STDERR_CANCELLED'));
    };
    stream.once('drain', drain);
    stream.once('error', error);
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
  });
};
export function stderrFrame(index) {
  const prefix = Buffer.from(`frame:${String(index).padStart(4, '0')}:π🙂漢字\n`);
  const frame = Buffer.alloc(FRAME_BYTES, 0x78);
  prefix.copy(frame);
  Buffer.from(`\nend:${index}:🙂\n`).copy(frame, FRAME_BYTES - Buffer.byteLength(`\nend:${index}:🙂\n`));
  return frame;
}
export async function runBoundedStderrStream({ stream, frames, intervalMs, signal, notify = () => {} }) {
  if (
    !Number.isSafeInteger(frames) ||
    frames < 1 ||
    frames > 2048 ||
    !Number.isSafeInteger(intervalMs) ||
    intervalMs < 1 ||
    intervalMs > 100 ||
    frames * intervalMs > 30000
  )
    throw Error('STDERR_STREAM_BUDGET');
  let totalBytes = 0,
    completedFrames = 0;
  try {
    for (let i = 0; i < frames; i++) {
      const frame = stderrFrame(i);
      const split = Buffer.byteLength(`frame:${String(i).padStart(4, '0')}:π`) + 1;
      // Force a multibyte split in the emoji; each write awaits actual backpressure.
      await write(stream, frame.subarray(0, split), signal);
      totalBytes += split;
      await wait(intervalMs, signal);
      await write(stream, frame.subarray(split), signal);
      totalBytes += frame.length - split;
      completedFrames++;
      if (completedFrames % 64 === 0) notify({ type: 'stderr-stream-progress', completedFrames, totalBytes });
    }
    const end = Buffer.from(`\nSTDERR_STREAM_COMPLETE_${frames}:π🙂\n`);
    await write(stream, end, signal);
    totalBytes += end.length;
    notify({ type: 'stderr-stream-complete', completedFrames, totalBytes });
    return { status: 'completed', completedFrames, totalBytes };
  } catch (error) {
    if (signal?.aborted) {
      notify({ type: 'stderr-stream-cancelled', completedFrames, totalBytes });
      return { status: 'cancelled', completedFrames, totalBytes };
    }
    throw error;
  }
}
