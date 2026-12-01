/** One raw next() owner. Abort stops the waiter, never discards its I/O. */
export class AcpPromptCursor {
  private pending?: Promise<IteratorResult<string>>;
  private stopped = false;
  constructor(private readonly source: AsyncIterator<string>) {}
  private start() {
    if (!this.pending) this.pending = Promise.resolve().then(() => this.source.next());
    return this.pending;
  }
  async next(signal?: AbortSignal): Promise<IteratorResult<string>> {
    signal?.throwIfAborted();
    if (this.stopped) throw new Error('ACP_PROMPT_CURSOR_STOPPED');
    const operation = this.start();
    let abort: (() => void) | undefined;
    try {
      const result = signal
        ? await Promise.race([
            operation,
            new Promise<never>((_, reject) => {
              abort = () => reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
              signal.addEventListener('abort', abort, { once: true });
              if (signal.aborted) abort();
            }),
          ])
        : await operation;
      // Keep even an already-resolved raw result when abort won this boundary.
      signal?.throwIfAborted();
      if (this.pending === operation) this.pending = undefined;
      return result;
    } finally {
      if (abort) signal?.removeEventListener('abort', abort);
    }
  }
  async cancelNext(): Promise<IteratorResult<string> | null> {
    if (this.stopped) return null;
    const operation = this.start();
    const result = await operation;
    if (this.pending === operation) this.pending = undefined;
    return this.stopped ? null : result;
  }
  stopNewReads() {
    this.stopped = true;
  }
  async settlePending(): Promise<void> {
    if (this.pending) {
      try {
        await this.pending;
      } finally {
        this.pending = undefined;
      }
    }
  }
  snapshot() {
    return { pending: Boolean(this.pending), stopped: this.stopped };
  }
}
