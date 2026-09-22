export type StableBoundary = 'run' | 'turn' | 'model';
export type StablePhase = 'before' | 'after' | 'error' | 'cancel';
export interface StableLifecycleEvent { boundary: StableBoundary; phase: StablePhase; operationId: string; planRevision: number; parentRunId?: string; trigger?: 'conversation' | 'child' | 'manual' | 'schedule'; fallback?: boolean }
export abstract class StableLifecycleSink { abstract emit(event: StableLifecycleEvent): void | Promise<void> }

export class StableAgentLifecycle {
  private readonly emitted = new Set<string>();
  constructor(private readonly sink: StableLifecycleSink) {}
  async execute<T>(input: { boundary: StableBoundary; operationId: string; planRevision: number; parentRunId?: string; trigger?: StableLifecycleEvent['trigger']; fallback?: boolean; signal?: AbortSignal }, work: () => Promise<T>) {
    await this.once({ ...input, phase: 'before' });
    if (input.signal?.aborted) { await this.once({ ...input, phase: 'cancel' }); throw new Error('HOOK_LIFECYCLE_CANCELLED'); }
    try {
      const result = await work();
      if (input.signal?.aborted) { await this.once({ ...input, phase: 'cancel' }); throw new Error('HOOK_LIFECYCLE_CANCELLED'); }
      await this.once({ ...input, phase: 'after' });
      return result;
    } catch (error) {
      if (error instanceof Error && error.message === 'HOOK_LIFECYCLE_CANCELLED') throw error;
      await this.once({ ...input, phase: input.signal?.aborted ? 'cancel' : 'error' });
      throw error;
    }
  }
  async *executeStream<T>(input: { boundary: StableBoundary; operationId: string; planRevision: number; parentRunId?: string; trigger?: StableLifecycleEvent['trigger']; fallback?: boolean; signal?: AbortSignal }, stream: AsyncGenerator<unknown, T, unknown>): AsyncGenerator<unknown, T, unknown> {
    return yield* this.stream(input, stream);
  }
  private async *stream<T>(input: { boundary: StableBoundary; operationId: string; planRevision: number; parentRunId?: string; trigger?: StableLifecycleEvent['trigger']; fallback?: boolean; signal?: AbortSignal }, stream: AsyncGenerator<unknown, T, unknown>): AsyncGenerator<unknown, T, unknown> {
    await this.once({ ...input, phase: 'before' });
    try {
      while (true) {
        if (input.signal?.aborted) throw new Error('HOOK_LIFECYCLE_CANCELLED');
        const next = await stream.next();
        if (next.done) { await this.once({ ...input, phase: 'after' }); return next.value; }
        yield next.value;
      }
    } catch (error) {
      await this.once({ ...input, phase: input.signal?.aborted || (error instanceof Error && error.message === 'HOOK_LIFECYCLE_CANCELLED') ? 'cancel' : 'error' });
      throw error;
    }
  }
  private async once(event: StableLifecycleEvent) {
    const key = `${event.boundary}:${event.phase}:${event.operationId}`;
    if (this.emitted.has(key)) return;
    this.emitted.add(key);
    await this.sink.emit(Object.freeze({ ...event }));
  }
}
