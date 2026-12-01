import { boundedJsonByteLength } from '@/server/shared/helpers/bounded-json-byte-length';
import { channelStreamBudget, reserveStreamBytes, StreamCapacityError, type StreamResourceBudget } from '@/server/shared/helpers/http/stream-resource-budget';

type Entry<T> = { value: T; bytes: number; release: () => void };

/** One awaited producer per driver; waiting payloads are charged to the shared budget too. */
export class BoundedEventChannel<T> implements AsyncIterable<T> {
  private readonly queue: Entry<T>[] = [];
  private readonly waiters = new Set<() => void>();
  private bytes = 0;
  private waiting = 0;
  private closed = false;
  private failure?: unknown;
  private wake?: () => void;
  private readonly onAbort = () => this.cancel(this.options.signal?.reason ?? new Error('Channel cancelled'));
  constructor(private readonly options: { maxBytes?: number; maxWaiting?: number; budget?: StreamResourceBudget; signal?: AbortSignal } = {}) {
    options.signal?.addEventListener('abort', this.onAbort, { once: true });
    if (options.signal?.aborted) this.cancel(options.signal.reason);
  }
  async push(value: T): Promise<void> {
    if (this.closed) {
      if (this.failure) throw this.failure;
      return;
    }
    const maxBytes = this.options.maxBytes ?? 1024 * 1024;
    const bytes = boundedJsonByteLength(value, Math.max(0, Math.floor((maxBytes - 256) / 2))) * 2 + 256;
    if (bytes > maxBytes) throw new StreamCapacityError(`Channel event exceeds ${maxBytes} retained bytes`);
    if (this.waiting >= (this.options.maxWaiting ?? 64)) throw new StreamCapacityError('Channel pending producer limit exceeded');
    const release = reserveStreamBytes(channelStreamBudget, bytes, this.options.budget);
    this.waiting++;
    try {
      while (!this.closed && this.bytes + bytes > maxBytes) await new Promise<void>((resolve) => this.waiters.add(resolve));
      if (this.closed) {
        if (this.failure) throw this.failure;
        return;
      }
      this.queue.push({ value, bytes, release });
      this.bytes += bytes;
      this.wake?.();
      this.wake = undefined;
    } catch (error) {
      release();
      throw error;
    } finally {
      this.waiting--;
      if (this.closed) release();
    }
  }
  close(): void {
    this.closed = true;
    this.options.signal?.removeEventListener('abort', this.onAbort);
    this.notify();
  }
  cancel(error: unknown = new Error('Channel cancelled')): void {
    this.failure = error instanceof Error ? error : new Error(String(error ?? 'Channel cancelled'));
    this.closed = true;
    this.options.signal?.removeEventListener('abort', this.onAbort);
    for (const entry of this.queue.splice(0)) {
      this.bytes -= entry.bytes;
      entry.release();
    }
    this.notify();
  }
  private notify() {
    this.wake?.();
    this.wake = undefined;
    for (const resolve of this.waiters) resolve();
    this.waiters.clear();
  }
  snapshot() {
    return { queuedBytes: this.bytes, queuedEvents: this.queue.length, waitingProducers: this.waiting, closed: this.closed };
  }
  async *[Symbol.asyncIterator](): AsyncGenerator<T> {
    try {
      while (true) {
        const entry = this.queue.shift();
        if (entry) {
          // Consumer-held event remains charged until it requests the next event or returns.
          try {
            yield entry.value;
          } finally {
            this.bytes -= entry.bytes;
            entry.release();
            this.notify();
          }
          continue;
        }
        if (this.closed) {
          if (this.failure) throw this.failure;
          return;
        }
        await new Promise<void>((resolve) => {
          this.wake = resolve;
        });
      }
    } finally {
      this.cancel();
    }
  }
}
