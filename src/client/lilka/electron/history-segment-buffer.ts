import type { CapturedHistory } from '@/server/lilka/memories/domain/services/history.service';

/** Bounded in-memory staging. A failed send retains the exact immutable events
 * for an idempotent retry; changing authority discards the old staging area. */
export class HistorySegmentBuffer {
  private authority: string | null = null;
  private events: CapturedHistory[] = [];
  private openedAt = 0;
  private generation = 0;
  private sending?: Promise<boolean>;
  constructor(
    private readonly maxBytes = 16 * 1024 * 1024,
    private readonly maxEvents = 60,
  ) {}

  get size(): number {
    return this.events.length;
  }
  authorize(principalId: string, deviceId: string, version: number): boolean {
    const authority = JSON.stringify([principalId, deviceId, version]);
    if (authority === this.authority) return false;
    this.clear();
    this.authority = authority;
    return true;
  }
  clear(): void {
    this.events = [];
    this.generation++;
    this.openedAt = 0;
  }
  due(now: number, seconds: number): boolean {
    return this.size > 0 && now - this.openedAt >= seconds * 1000;
  }
  append(event: CapturedHistory, now: number, seconds: number): boolean {
    if (this.sending || this.size >= this.maxEvents) return false;
    const candidate = [...this.events, event];
    if (Buffer.byteLength(JSON.stringify(candidate)) > this.maxBytes) return false;
    const times = candidate.map((item) => new Date(item.observedAt).getTime());
    if (Math.max(...times) - Math.min(...times) > seconds * 1000) return false;
    if (!this.size) this.openedAt = now;
    this.events.push(Object.freeze({ ...event, ...(event.screenshot ? { screenshot: Object.freeze({ ...event.screenshot }) } : {}) }));
    return true;
  }
  async flush(send: (events: CapturedHistory[]) => Promise<boolean>): Promise<boolean> {
    if (this.sending) return this.sending;
    if (!this.size) return true;
    const generation = this.generation;
    const events = [...this.events];
    const sending = (async () => {
      let accepted = false;
      try {
        accepted = await send(events);
      } catch {
        /* Retry the same segment after transport failure. */
      }
      if (generation !== this.generation) return false;
      if (accepted) {
        this.events = [];
        this.openedAt = 0;
      }
      return accepted;
    })();
    this.sending = sending;
    try {
      return await sending;
    } finally {
      if (this.sending === sending) this.sending = undefined;
    }
  }
}
