import { contextSourceBudget, reserveStreamBytes } from '@/server/shared/helpers/http/stream-resource-budget';

export class ContextSourceCapacityError extends Error {
  readonly code = 'CONTEXT_SOURCE_CAPACITY';
  constructor() {
    super('CONTEXT_SOURCE_CAPACITY');
  }
}

/** One actual consumer, not a query timeout. close() fences new reads, but SQL
 * credit remains owned until its real Promise settles. Caller closes only after
 * actual provider/compressor/writer finally, never after an abort race. */
export class ContextSourceOwner {
  private closing = false;
  private pending = 0;
  private readonly releases = new Set<() => void>();
  async hydrate<T>(inventory: () => Promise<{ bytes: number; rows: number }>, read: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    if (this.closing || signal?.aborted) throw signal?.reason ?? new Error('CONTEXT_SOURCE_CLOSED');
    this.pending++;
    let release: (() => void) | undefined;
    try {
      const stats = await inventory();
      if (this.closing || signal?.aborted) throw signal?.reason ?? new Error('CONTEXT_SOURCE_CLOSED');
      if (
        !Number.isSafeInteger(stats.bytes) ||
        !Number.isSafeInteger(stats.rows) ||
        stats.bytes < 0 ||
        stats.rows < 0 ||
        stats.rows > 10000 ||
        stats.bytes > 8 * 1024 * 1024
      )
        throw new ContextSourceCapacityError();
      // Persisted UTF8 decoded strings + entity/JSON/prompt copies allowance.
      const charged = stats.bytes * 4 + stats.rows * 1024;
      try {
        release = reserveStreamBytes(contextSourceBudget, charged);
      } catch {
        throw new ContextSourceCapacityError();
      }
      this.releases.add(release);
      const result = await read(); // Deliberately not waitForStreamOperation.
      if (this.closing || signal?.aborted) throw signal?.reason ?? new Error('CONTEXT_SOURCE_CLOSED');
      return result;
    } catch (error) {
      if (release) {
        this.releases.delete(release);
        release();
      }
      throw error;
    } finally {
      this.pending--;
      this.releaseIfSettled();
    }
  }
  close(): void {
    this.closing = true;
    this.releaseIfSettled();
  }
  private releaseIfSettled(): void {
    if (!this.closing || this.pending) return;
    for (const release of this.releases) release();
    this.releases.clear();
  }
}
