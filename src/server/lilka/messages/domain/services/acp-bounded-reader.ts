import type { Readable } from 'node:stream';
import { reserveStreamBytes, StreamResourceBudget } from '@/server/shared/helpers/http/stream-resource-budget';
export const acpRawReaderBudget = new StreamResourceBudget(16 * 1024 * 1024);
export type AcpBoundedReader = AsyncIterable<string> & { close(): void; closed: Promise<void> };
export class AcpStdoutCapacityError extends Error {
  readonly code = 'ACP_STDOUT_FRAME_CAPACITY';
  constructor(message: string) {
    super(`ACP_STDOUT_FRAME_CAPACITY: ${message}`);
    this.name = 'AcpStdoutCapacityError';
  }
}
/** Pull-only framing. A delivered string belongs to this reader until next()/close.
 * No UTF-8 decoding or JSON parsing occurs before the byte capacity check. */
export function createBoundedAcpReader(source: Readable, { maxFrameBytes = 1024 * 1024 }: { maxFrameBytes?: number } = {}): AcpBoundedReader {
  if (!Number.isSafeInteger(maxFrameBytes) || maxFrameBytes < 1 || maxFrameBytes > 1024 * 1024) throw new Error('ACP_STDOUT_INVALID_FRAME_LIMIT');
  const input = source[Symbol.asyncIterator]();
  let closing = false,
    disposed = false,
    inflight = false,
    sourceClosed = source.closed;
  const leases = new Set<() => void>();
  const charge = (bytes: number) => {
    const release = reserveStreamBytes(acpRawReaderBudget, bytes);
    let live = true;
    const owned = () => {
      if (live) {
        live = false;
        leases.delete(owned);
        release();
      }
    };
    leases.add(owned);
    return owned;
  };
  let resolveClosed!: () => void;
  const closed = new Promise<void>((resolve) => {
    resolveClosed = resolve;
  });
  let chunk: Buffer | undefined,
    offset = 0,
    chunkRelease: (() => void) | undefined,
    deliveredRelease: (() => void) | undefined,
    frameBytes = 0;
  let pieces: Array<{ buffer: Buffer; release: () => void }> = [];
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    closing = true;
    chunk = undefined;
    pieces = [];
    for (const release of [...leases]) release();
    resolveClosed();
  };
  source.once('close', () => {
    sourceClosed = true;
    if (closing) dispose();
  });
  const close = () => {
    if (closing) return;
    closing = true;
    source.destroy();
    if (sourceClosed || source.closed) dispose();
  };
  const append = (buffer: Buffer) => {
    if (!buffer.length) return;
    if (frameBytes + buffer.length > maxFrameBytes || pieces.length >= 1024)
      throw new AcpStdoutCapacityError('ACP stdout frame exceeds raw byte/fragment capacity');
    const release = charge(buffer.length + 128);
    try {
      pieces.push({ buffer: Buffer.from(buffer), release });
      frameBytes += buffer.length;
    } catch (error) {
      release();
      throw error;
    }
  };
  const decode = () => {
    const releaseString = charge(frameBytes * 4 + 128),
      releaseTemporary = charge(frameBytes * 2 + 128);
    try {
      const bytes = Buffer.concat(
        pieces.map((piece) => piece.buffer),
        frameBytes,
      );
      let text = bytes.toString('utf8');
      if (text.endsWith('\r')) text = text.slice(0, -1);
      for (const piece of pieces) piece.release();
      pieces = [];
      frameBytes = 0;
      deliveredRelease = releaseString;
      return text;
    } catch (error) {
      releaseString();
      throw error;
    } finally {
      releaseTemporary();
    }
  };
  const next = async (): Promise<IteratorResult<string>> => {
    if (inflight) throw new Error('ACP_STDOUT_CONCURRENT_NEXT');
    if (closing) return { done: true, value: undefined };
    inflight = true;
    deliveredRelease?.();
    deliveredRelease = undefined;
    try {
      for (;;) {
        if (closing) return { done: true, value: undefined };
        if (chunk) {
          const newline = chunk.indexOf(10, offset),
            end = newline < 0 ? chunk.length : newline;
          append(chunk.subarray(offset, end));
          offset = newline < 0 ? end : end + 1;
          if (offset === chunk.length) {
            chunk = undefined;
            chunkRelease?.();
            chunkRelease = undefined;
          }
          if (newline >= 0) return { done: false, value: decode() };
        }
        const item = await input.next();
        if (closing) return { done: true, value: undefined };
        if (item.done) {
          if (frameBytes) return { done: false, value: decode() };
          close();
          return { done: true, value: undefined };
        }
        if (!Buffer.isBuffer(item.value) || item.value.length > 1024 * 1024)
          throw new AcpStdoutCapacityError('ACP stdout raw chunk exceeds capacity or is already decoded');
        chunkRelease = charge(item.value.length + 128);
        chunk = item.value;
        offset = 0;
      }
    } catch (error) {
      const requestedClose = closing;
      close();
      if (requestedClose) return { done: true, value: undefined };
      throw error;
    } finally {
      inflight = false;
    }
  };
  const iterator: AsyncIterator<string> = {
    next,
    async return() {
      close();
      await closed;
      return { done: true, value: undefined };
    },
  };
  return { close, closed, [Symbol.asyncIterator]: () => iterator };
}
