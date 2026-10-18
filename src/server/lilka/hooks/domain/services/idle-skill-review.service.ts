import { Injectable } from '@nestjs/common';

type PendingReview = { dueAt: number; run: (signal: AbortSignal) => Promise<void>; controller: AbortController };

/** Uses the existing hook worker's maintenance tick. No independent timer or
 * durable backlog: restart discards stale conversation closures. */
@Injectable()
export class IdleSkillReviewService {
  static readonly IDLE_MS = 15 * 60_000;
  generation = 0;
  private readonly pending = new Map<string, PendingReview>();
  private readonly running = new Map<string, AbortController>();
  private readonly activeRuns = new Set<string>();

  activity(runId: string, starting: boolean): void {
    this.generation++;
    if (starting) this.activeRuns.add(runId);
    for (const review of this.pending.values()) review.dueAt = Date.now() + IdleSkillReviewService.IDLE_MS;
    for (const controller of this.running.values()) controller.abort();
  }

  finished(runId: string): void {
    this.activeRuns.delete(runId);
  }

  schedule(key: string, run: PendingReview['run'], now = Date.now(), expectedGeneration = this.generation): void {
    if (expectedGeneration !== this.generation) return;
    this.pending.get(key)?.controller.abort();
    this.pending.set(key, { dueAt: now + IdleSkillReviewService.IDLE_MS, run, controller: new AbortController() });
  }

  async drain(now = Date.now()): Promise<void> {
    if (this.activeRuns.size || this.running.size) return;
    for (const [key, review] of this.pending) {
      if (review.dueAt > now) continue;
      this.pending.delete(key);
      if (review.controller.signal.aborted) continue;
      this.running.set(key, review.controller);
      try {
        await review.run(review.controller.signal);
      } finally {
        this.running.delete(key);
      }
      // One review per tick; resume interactive work immediately on activity.
      return;
    }
  }

  clear(): void {
    this.activity('', false);
    for (const review of this.pending.values()) review.controller.abort();
    this.pending.clear();
    this.activeRuns.clear();
  }
}
