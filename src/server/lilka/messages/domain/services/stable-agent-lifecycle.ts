import type { HookEventName } from '@/server/shared/hooks';
import type { StationHarness } from '@/server/shared/types/agency.type';
import type { AiModelConfig } from '@/server/shared/types/ai-provider.type';
import type { DotAgentsActor } from '@/shared/dotagents-sdk';
import type { AgentCapabilityModelsConfig } from '@/shared/models/capability-defaults.schema';

export type StableBoundary = 'run' | 'turn' | 'context' | 'tool';
export type StablePhase = 'before' | 'after' | 'error' | 'cancel';

/**
 * Pure translation from the internal lifecycle matrix (boundary × phase, refined
 * by operationKind/parentRunId) to a flat, named {@link HookEventName}. Returns
 * `null` when the combination has no corresponding event (e.g. the dropped
 * `model` boundary, or `context` phases without a recognized operationKind). A
 * `null` result means the lifecycle must NOT emit — a silent skip.
 */
export function resolveEventName(boundary: StableBoundary, phase: StablePhase, ctx: { operationKind?: string; parentRunId?: string }): HookEventName | null {
  switch (boundary) {
    case 'run':
      if (phase === 'before') return ctx.parentRunId ? 'subagent_start' : 'session_start';
      if (phase === 'after') return ctx.parentRunId ? 'subagent_stop' : 'session_end';
      if (phase === 'cancel') return 'run_cancel';
      return null;
    case 'turn':
      if (phase === 'before') return 'agent_message_before';
      if (phase === 'after') return 'agent_message_after';
      if (phase === 'cancel') return 'turn_interrupt';
      return null;
    case 'context':
      if (ctx.operationKind === 'limit_reached') return phase === 'before' ? 'context_limit_reached' : null;
      if (ctx.operationKind === 'prune') return phase === 'before' ? 'context_history_prune' : null;
      if (ctx.operationKind === 'reset') return phase === 'before' ? 'session_reset' : null;
      if (ctx.operationKind === 'assembly') {
        if (phase === 'before') return 'user_message_before';
        if (phase === 'after') return 'user_message_after';
        return null;
      }
      if (ctx.operationKind === 'compression') {
        if (phase === 'before') return 'context_compression_before';
        if (phase === 'after') return 'context_compression_after';
        return null;
      }
      return null;
    case 'tool':
      if (phase === 'before') return 'tool_calling_before';
      if (phase === 'after') return 'tool_calling_after';
      if (phase === 'error' || phase === 'cancel') return 'tool_calling_error';
      return null;
    default:
      return null;
  }
}

export interface StableLifecycleEvent {
  boundary: StableBoundary;
  phase: StablePhase;
  eventName: HookEventName;
  operationId: string;
  planRevision: number;
  runId?: string;
  userId?: string;
  projectId?: string;
  agentId?: string;
  agentName?: string;
  activeModel?: AiModelConfig | null;
  supportModel?: AiModelConfig | null;
  agentModels?: AgentCapabilityModelsConfig | null;
  actor?: DotAgentsActor | null;
  actionPath?: string[];
  toolName?: string;
  operationKind?: string;
  parentRunId?: string;
  conversationId?: string;
  taskId?: string;
  stationHarness?: Pick<StationHarness, 'userMemory' | 'projectMemory' | 'knowledge'>;
  trigger?: 'conversation' | 'child' | 'manual' | 'schedule' | 'event' | 'goal';
  triggerId?: string;
  fallback?: boolean;
  signal?: AbortSignal;
  userMessageCount?: number;
  toolErrorCount?: number;
  toolStatus?: 'success' | 'error';
}
type StableLifecycleInput = Omit<StableLifecycleEvent, 'phase' | 'eventName'> & { signal?: AbortSignal };

/**
 * An event accepted by a {@link StableLifecycleSink}. The emit-path
 * ({@link StableAgentLifecycle.once}) always provides a resolved `eventName`, but
 * direct callers (context assembly/compression, tool execution, conversation
 * close) build the event without one — the sink resolves it from
 * boundary/phase/operationKind.
 */
export type EmittableLifecycleEvent = Omit<StableLifecycleEvent, 'eventName'> & { eventName?: HookEventName };

export abstract class StableLifecycleSink {
  abstract emit(event: EmittableLifecycleEvent): void | Promise<void>;
}

const MAX_EMITTED_LIFECYCLE_KEYS = 10_000;

export class StableAgentLifecycle {
  private readonly emitted = new Set<string>();
  constructor(private readonly sink: StableLifecycleSink) {}
  async execute<T>(input: StableLifecycleInput, work: () => Promise<T>) {
    await this.once(input, 'before');
    if (input.signal?.aborted) {
      await this.once(input, 'cancel');
      throw new Error('HOOK_LIFECYCLE_CANCELLED');
    }
    try {
      const result = await work();
      if (input.signal?.aborted) {
        await this.once(input, 'cancel');
        throw new Error('HOOK_LIFECYCLE_CANCELLED');
      }
      await this.once(input, 'after');
      return result;
    } catch (error) {
      if (error instanceof Error && error.message === 'HOOK_LIFECYCLE_CANCELLED') throw error;
      await this.once(input, input.signal?.aborted ? 'cancel' : 'error');
      throw error;
    }
  }
  async *executeStream<T>(input: StableLifecycleInput, stream: AsyncGenerator<unknown, T, unknown>): AsyncGenerator<unknown, T, unknown> {
    return yield* this.stream(input, stream);
  }
  private async *stream<T>(input: StableLifecycleInput, stream: AsyncGenerator<unknown, T, unknown>): AsyncGenerator<unknown, T, unknown> {
    await this.once(input, 'before');
    try {
      while (true) {
        if (input.signal?.aborted) throw new Error('HOOK_LIFECYCLE_CANCELLED');
        const next = await stream.next();
        if (next.done) {
          await this.once(input, 'after');
          return next.value;
        }
        yield next.value;
      }
    } catch (error) {
      await this.once(input, input.signal?.aborted || (error instanceof Error && error.message === 'HOOK_LIFECYCLE_CANCELLED') ? 'cancel' : 'error');
      throw error;
    }
  }
  private async once(input: StableLifecycleInput, phase: StablePhase) {
    const eventName = resolveEventName(input.boundary, phase, input);
    // No mapped event for this boundary/phase (e.g. the dropped `model`
    // boundary): skip silently and emit nothing.
    if (!eventName) return;
    const key = `${input.boundary}:${phase}:${input.operationId}`;
    if (this.emitted.has(key)) return;
    this.emitted.add(key);
    if (this.emitted.size > MAX_EMITTED_LIFECYCLE_KEYS) {
      const oldest = this.emitted.values().next().value;
      if (oldest !== undefined) this.emitted.delete(oldest);
    }
    await this.sink.emit(Object.freeze({ ...input, phase, eventName }));
  }
}
