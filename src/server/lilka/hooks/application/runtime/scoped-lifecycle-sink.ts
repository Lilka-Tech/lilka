import type { DataSource } from 'typeorm';
import type { StableLifecycleEvent, StableLifecycleSink } from '@/server/lilka/messages/domain/services/stable-agent-lifecycle';
import { HookConfigurationRepository } from '../../domain/hook-configuration.repository';
import { EffectiveHookPlanResolver, type HookPlanDefinition } from '../planning/effective-hook-plan-resolver';
import { type ActionExecutionResult, HookRuntimeCoordinator, type HookRuntimeEvent, type RuntimeAction } from './hook-runtime-coordinator';

type Scope = { user: string; project: string; agent: string };
type Captured = { definitions: HookPlanDefinition[]; scope: Scope };
const NO_OWNER = '00000000-0000-0000-0000-000000000000';

/** Resolves every stable boundary when the run starts, then reuses that snapshot. */
export class ScopedLifecycleSink implements StableLifecycleSink {
  private readonly repository: HookConfigurationRepository;
  private readonly resolver = new EffectiveHookPlanResolver();
  private readonly runtime = new HookRuntimeCoordinator();
  private readonly captured = new Map<string, Captured>();

  constructor(
    dataSource: DataSource,
    private readonly userId: (preferred?: string) => Promise<string>,
    private readonly executeAction: (
      action: RuntimeAction,
      event: StableLifecycleEvent,
      scope: Scope,
      state: Record<string, unknown>,
    ) => Promise<ActionExecutionResult>,
    private readonly onEvent?: (event: HookRuntimeEvent, boundary: StableLifecycleEvent) => void | Promise<void>,
    private readonly onBoundary?: (event: StableLifecycleEvent) => void | Promise<void>,
    private readonly ensureProject?: (projectId: string) => Promise<void>,
  ) {
    this.repository = new HookConfigurationRepository(dataSource);
  }

  async emit(event: StableLifecycleEvent): Promise<void> {
    await this.execute(event, {});
  }

  async execute(event: StableLifecycleEvent, initialState: Record<string, unknown>): Promise<Record<string, unknown>> {
    const runId = event.runId ?? event.operationId;
    const captured = await this.captureForEvent(event, runId);
    const plan = this.resolvePlan(event, initialState, captured);
    const state = plan?.definitions.length
      ? (
          await this.runtime.execute({
            plan,
            state: initialState,
            executeAction: (action, context) =>
              this.executeAction(action, event.phase === 'cancel' ? { ...event, signal: undefined } : event, captured.scope, context.state),
            onEvent: (runtimeEvent) => this.onEvent?.(withProvenance(runtimeEvent, plan), event),
            signal: event.phase === 'cancel' ? undefined : event.signal,
          })
        ).state
      : initialState;
    this.releaseCompletedRun(event, runId);
    await this.onBoundary?.(event);
    return state;
  }

  private async captureForEvent(event: StableLifecycleEvent, runId: string): Promise<Captured> {
    const scopeKey = `${runId}:${event.agentId ?? NO_OWNER}`;
    const existing = this.captured.get(scopeKey);
    if (existing) return existing;
    if (event.projectId) await this.ensureProject?.(event.projectId);
    const captured = await this.capture({
      user: await this.userId(event.userId),
      project: event.projectId ?? NO_OWNER,
      agent: event.agentId ?? NO_OWNER,
    });
    this.captured.set(scopeKey, captured);
    return captured;
  }

  private resolvePlan(event: StableLifecycleEvent, state: Record<string, unknown>, captured: Captured) {
    if (event.boundary === 'context' && event.phase === 'cancel') return null;
    return this.resolver.resolve({
      event: { boundary: event.boundary, phase: event.phase },
      owners: captured.scope,
      metadata: {
        trigger: { kind: event.trigger ?? 'conversation' },
        operation: { kind: event.operationKind ?? event.boundary },
        tool: { name: event.toolName },
        context: {
          tokenCount: (state.context as { tokenCount?: number } | undefined)?.tokenCount ?? 0,
        },
      },
      definitions: captured.definitions,
    });
  }

  private releaseCompletedRun(event: StableLifecycleEvent, runId: string): void {
    if (event.boundary !== 'run' || event.phase === 'before') return;
    for (const key of this.captured.keys()) if (key.startsWith(`${runId}:`)) this.captured.delete(key);
  }

  private async capture(scope: Scope): Promise<Captured> {
    const definitions = (await Promise.all((['user', 'project', 'agent'] as const).map((owner) => this.repository.listForOwner(owner, scope[owner])))).flat();
    return { definitions: structuredClone(definitions), scope };
  }
}

function withProvenance(event: HookRuntimeEvent, plan: ReturnType<EffectiveHookPlanResolver['resolve']>): HookRuntimeEvent {
  const definition = plan.definitions.find((candidate) => candidate.actions.some((action) => action.id === event.actionId));
  const action = definition?.actions.find((candidate) => candidate.id === event.actionId);
  if (!definition || !action) return event;
  const policy = action.failurePolicy as { kind?: string; actionId?: string };
  return {
    ...event,
    provenance: {
      sourceScope: definition.ownerType,
      resolutionReason: plan.resolution.mode,
      order: action.order,
      tieBreak: action.id,
      executor: String(action.config.kind ?? 'unknown'),
      failurePolicy: policy.kind ?? 'stop',
      fallback: policy.kind === 'fallback' ? (policy.actionId ?? null) : null,
    },
  };
}
