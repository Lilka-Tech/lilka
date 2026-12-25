import { Injectable } from '@nestjs/common';
import type { UUID } from '@/server/shared/types/uuid';

export type StreamIdlePauseScope = 'client-request' | 'compaction' | 'connection-setup' | 'tool-execute';

@Injectable()
export class StreamIdlePauseTracker {
  private readonly depthByRun = new Map<UUID, number>();
  private readonly inFlightToolsByRun = new Map<UUID, Set<string>>();

  isPaused(runId: UUID): boolean {
    return (this.depthByRun.get(runId) ?? 0) > 0 || (this.inFlightToolsByRun.get(runId)?.size ?? 0) > 0;
  }

  async runPaused<T>(runId: UUID, _scope: StreamIdlePauseScope, fn: () => Promise<T>): Promise<T> {
    this.enter(runId);
    try {
      return await fn();
    } finally {
      this.exit(runId);
    }
  }

  enter(runId: UUID): void {
    this.depthByRun.set(runId, (this.depthByRun.get(runId) ?? 0) + 1);
  }

  exit(runId: UUID): void {
    const next = (this.depthByRun.get(runId) ?? 0) - 1;
    if (next <= 0) this.depthByRun.delete(runId);
    else this.depthByRun.set(runId, next);
  }

  markToolStarted(runId: UUID, toolCallId: string): void {
    const set = this.inFlightToolsByRun.get(runId) ?? new Set<string>();
    set.add(toolCallId);
    this.inFlightToolsByRun.set(runId, set);
  }

  markToolFinished(runId: UUID, toolCallId: string): void {
    const set = this.inFlightToolsByRun.get(runId);
    if (!set) return;
    set.delete(toolCallId);
    if (set.size === 0) this.inFlightToolsByRun.delete(runId);
  }

  observeStreamChunk(runId: UUID, chunk: { type: string; toolCallId?: unknown; preliminary?: unknown }): void {
    if (typeof chunk.toolCallId !== 'string' || !chunk.toolCallId) return;
    if (chunk.type === 'tool-call') {
      this.markToolStarted(runId, chunk.toolCallId);
      return;
    }
    if (chunk.type === 'tool-result' && chunk.preliminary === true) return;
    if (chunk.type === 'tool-result' || chunk.type === 'tool-error') {
      this.markToolFinished(runId, chunk.toolCallId);
    }
  }

  clear(runId: UUID): void {
    this.depthByRun.delete(runId);
    this.inFlightToolsByRun.delete(runId);
  }

  clearInFlightTools(runId: UUID): void {
    this.inFlightToolsByRun.delete(runId);
  }
}
