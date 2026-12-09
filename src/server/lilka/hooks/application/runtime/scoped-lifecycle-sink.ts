import { join } from 'node:path';
import type { DataSource } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { GenerationRunHookDiagnosticsService } from '@/server/lilka/messages/domain/services/generation-run-hook-diagnostics.service';
import { type EmittableLifecycleEvent, resolveEventName, type StableLifecycleSink } from '@/server/lilka/messages/domain/services/stable-agent-lifecycle';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { CONVERSATION_TITLER_AGENT_ID } from '@/server/shared/constants/conversation-titler.constants';
import { IMPROVEMENT_MANAGER_AGENT_ID } from '@/server/shared/constants/improvement-manager.constants';
import { DOTAGENTS_DIR } from '@/server/shared/dotagents';
import { resolveDotAgentsUserRoot } from '@/server/shared/helpers/dotagents-home.helper';
import type { HookEventName } from '@/server/shared/hooks';
import { HookConfigurationRepository } from '../../domain/hook-configuration.repository';
import { IdleSkillReviewService } from '../../domain/services/idle-skill-review.service';
import { DotAgentsHookDefinitionSource } from '../../outbound/sources/dotagents-hook-definition.source';
import { useFileHookSource } from './hook-source-policy';
import { EffectiveHookPlanResolver, type HookPlanDefinition } from '../planning/effective-hook-plan-resolver';
import type { DotAgentsDeferredTask, DotAgentsMemoryRuntimeContract, DotAgentsMemoryTaskExecutor } from './dotagents-memory-runtime.contract';
import { type ActionExecutionResult, HookRuntimeCoordinator, type HookRuntimeEvent, type RuntimeAction } from './hook-runtime-coordinator';

type Scope = { user: string; project: string; agent: string };
type Captured = { definitions: HookPlanDefinition[]; scope: Scope };
const NO_OWNER = '00000000-0000-0000-0000-000000000000';

/**
 * A lifecycle event as seen by the sink. The emit-path ({@link StableAgentLifecycle})
 * always provides a resolved `eventName`, but direct callers (context assembly,
 * compression, tool execution) build the event without one; the sink resolves it
 * from boundary/phase/operationKind.
 */
export type SinkLifecycleEvent = EmittableLifecycleEvent;

/** Resolves every stable boundary when the run starts, then reuses that snapshot. */
export class ScopedLifecycleSink implements StableLifecycleSink {
  private readonly repository: HookConfigurationRepository;
  private readonly resolver = new EffectiveHookPlanResolver();
  private readonly runtime = new HookRuntimeCoordinator();
  private readonly captured = new Map<string, Captured>();
  private readonly dotAgentsSources = new Map<string, DotAgentsHookDefinitionSource>();

  constructor(
    private readonly dataSource: DataSource,
    private readonly userId: (preferred?: string) => Promise<string>,
    private readonly executeAction: (
      action: RuntimeAction,
      event: SinkLifecycleEvent,
      scope: Scope,
      state: Record<string, unknown>,
    ) => Promise<ActionExecutionResult>,
    private readonly onEvent?: (event: HookRuntimeEvent, boundary: SinkLifecycleEvent) => void | Promise<void>,
    private readonly onBoundary?: (event: SinkLifecycleEvent) => void | Promise<void>,
    private readonly ensureProject?: (projectId: string) => Promise<void>,
    private readonly runDiagnostics?: GenerationRunHookDiagnosticsService,
    private readonly idleReviews?: IdleSkillReviewService,
    private readonly memoryRuntime?: DotAgentsMemoryRuntimeContract,
    private readonly memoryTasks?: DotAgentsMemoryTaskExecutor,
  ) {
    this.repository = new HookConfigurationRepository(dataSource);
  }

  async emit(event: EmittableLifecycleEvent): Promise<void> {
    await this.execute(event, {});
  }

  async execute(event: SinkLifecycleEvent, initialState: Record<string, unknown>): Promise<Record<string, unknown>> {
    try {
      return await this.executeCaptured(event, initialState);
    } catch (error) {
      this.idleReviews?.finished(event.runId ?? event.operationId);
      throw error;
    }
  }

  private async executeCaptured(event: SinkLifecycleEvent, initialState: Record<string, unknown>): Promise<Record<string, unknown>> {
    // Internal DotAgents extraction/consolidation runs must never re-trigger hooks.
    if (process.env.DOTAGENTS_INTERNAL === '1') return initialState;
    const runId = event.runId ?? event.operationId;
    if ((event.trigger ?? 'conversation') === 'conversation' && !event.parentRunId) {
      if (event.boundary === 'run' && event.phase === 'before') this.idleReviews?.activity(runId, true);
      else if (event.phase === 'before') this.idleReviews?.activity(runId, false);
      if (event.boundary === 'run' && ['after', 'error', 'cancel'].includes(event.phase)) this.idleReviews?.finished(runId);
    }
    const activityGeneration = this.idleReviews?.generation;
    // Direct callers (context assembly/compression, tool execution) build event
    // objects without a precomputed eventName; the emit-path (StableAgentLifecycle)
    // injects one. Resolve it here so both paths key off the same flat event.
    const eventName = event.eventName ?? resolveEventName(event.boundary, event.phase, event);
    // No mapped event (e.g. context cancel, or an unrecognized operationKind):
    // nothing to resolve or execute.
    if (!eventName) {
      this.releaseCompletedRun(eventName, runId);
      await this.onBoundary?.(event);
      return initialState;
    }
    let state = initialState;
    if (this.memoryRuntime) {
      const memory = await this.memoryRuntime.run({
        eventName,
        projectId: event.projectId,
        conversationId: event.conversationId,
        runId,
        toolName: event.toolName,
        toolInput: isRecord(initialState.toolInput) ? initialState.toolInput : undefined,
        state: initialState,
      });
      state = memory.toolInput ? { ...memory.state, toolInput: memory.toolInput } : memory.state;
    }
    const captured = await this.captureForEvent(event, runId);
    const resolvedEvent: SinkLifecycleEvent = { ...event, eventName };
    const deferred = Array.isArray(state.dotAgentsDeferredTasks) ? (state.dotAgentsDeferredTasks as DotAgentsDeferredTask[]) : [];
    if (this.memoryTasks && deferred.length > 0) {
      await this.memoryTasks.execute(deferred, resolvedEvent, captured.scope, state);
    }
    const plan = structuredClone(await this.resolvePlan(eventName, resolvedEvent, state, captured));
    if (
      plan &&
      this.idleReviews &&
      eventName === 'session_end' &&
      (event.trigger ?? 'conversation') === 'conversation' &&
      !event.parentRunId &&
      event.projectId &&
      event.agentId
    ) {
      const deferredIds = new Set(
        plan.definitions
          .flatMap((definition) => definition.actions)
          .filter((action) => action.applicable && isProjectImprovement(action))
          .map((action) => action.id),
      );
      if (deferredIds.size) {
        const scope = captured.scope;
        const stateSnapshot = structuredClone(state);
        this.idleReviews.schedule(
          `${scope.user}:${scope.project}:${scope.agent}:${event.conversationId ?? runId}`,
          async (signal) => {
            if (signal.aborted || (await this.userId()) !== scope.user) return;
            const owners = await this.dataSource.query(
              'SELECT a.id FROM agent_entity a INNER JOIN project_entity p ON p.id = ? WHERE a.id = ? AND (a.scopeProjectId IS NULL OR a.scopeProjectId = p.id)',
              [scope.project, scope.agent],
            );
            if (!owners.length || signal.aborted) return;
            const current = await this.capture(scope);
            const idleEvent = { ...resolvedEvent, operationId: `skill-review:${runId}`, runId: `skill-review:${runId}`, signal };
            const currentPlan = structuredClone(await this.resolvePlan(eventName, idleEvent, stateSnapshot, current));
            currentPlan.definitions = currentPlan.definitions
              .map((definition) => ({
                ...definition,
                actions: definition.actions.filter((action) => deferredIds.has(action.id) && isProjectImprovement(action)),
              }))
              .filter((definition) => definition.actions.length);
            await this.runtime.execute({
              plan: currentPlan,
              state: stateSnapshot,
              executeAction: (action, context) => this.executeAction(action, idleEvent, scope, context.state),
              onEvent: (runtimeEvent) => this.onEvent?.(withProvenance(runtimeEvent, currentPlan), idleEvent),
              signal,
            });
            await this.onBoundary?.(idleEvent);
          },
          Date.now(),
          activityGeneration,
        );
        plan.definitions = plan.definitions
          .map((definition) => ({ ...definition, actions: definition.actions.filter((action) => !deferredIds.has(action.id)) }))
          .filter((definition) => definition.actions.length);
      }
    }
    const nextState = plan?.definitions.length
      ? (
          await this.runtime.execute({
            plan,
            state,
            executeAction: (action, context) =>
              this.executeAction(
                action,
                resolvedEvent.phase === 'cancel' ? { ...resolvedEvent, signal: undefined } : resolvedEvent,
                captured.scope,
                context.state,
              ),
            onEvent: (runtimeEvent) => this.onEvent?.(withProvenance(runtimeEvent, plan), resolvedEvent),
            signal: event.phase === 'cancel' ? undefined : event.signal,
          })
        ).state
      : state;
    this.releaseCompletedRun(eventName, runId);
    await this.onBoundary?.(resolvedEvent);
    return nextState;
  }

  private async captureForEvent(event: SinkLifecycleEvent, runId: string): Promise<Captured> {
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

  private async resolvePlan(eventName: HookEventName, event: SinkLifecycleEvent, state: Record<string, unknown>, captured: Captured) {
    const baseMetadata = {
      trigger: { kind: event.trigger ?? 'conversation' },
      operation: { kind: event.operationKind ?? event.boundary },
      tool: { name: event.toolName, status: event.toolStatus },
      conversation: {
        userMessageCount: event.userMessageCount ?? numberOrZero(state.userMessageCount),
        toolErrorCount: event.toolErrorCount ?? (event.runId ? (this.runDiagnostics?.toolErrors(event.runId) ?? 0) : numberOrZero(state.toolErrorCount)),
      },
      context: {
        ...(state.context && typeof state.context === 'object' ? state.context : {}),
        tokenCount: (state.context as { tokenCount?: number } | undefined)?.tokenCount ?? 0,
      },
    };
    return this.resolver.resolve({
      event: eventName,
      owners: captured.scope,
      metadata: baseMetadata,
      definitions: captured.definitions,
    });
  }

  private releaseCompletedRun(eventName: HookEventName | null, runId: string): void {
    // A run completes on its terminal event (session/subagent stop or cancel).
    // run_cancel may arrive without a mapped eventName only when the boundary is
    // not `run`; guard on the resolved name.
    const terminal = eventName === 'session_end' || eventName === 'subagent_stop' || eventName === 'run_cancel';
    if (!terminal) return;
    this.runDiagnostics?.clear(runId);
    for (const key of this.captured.keys()) if (key.startsWith(`${runId}:`)) this.captured.delete(key);
  }

  private async capture(scope: Scope): Promise<Captured> {
    const fromFiles = useFileHookSource() ? await this.fileDefinitions(scope) : null;
    const definitions =
      fromFiles ??
      (await Promise.all((['user', 'project', 'agent'] as const).map((owner) => this.repository.listForOwner(owner, scope[owner])))).flat();
    return { definitions: structuredClone(definitions as HookPlanDefinition[]), scope };
  }

  /**
   * Definitions from `.agents`. Returns null when the project has no workspace
   * folder, so the caller keeps the SQLite projection instead of losing hooks.
   * One cached source per owner keeps the mtime cache warm.
   */
  private async fileDefinitions(scope: Scope): Promise<unknown[] | null> {
    const project = scope.project ? await this.dataSource.getRepository(ProjectEntity).findOneBy({ id: scope.project as never }) : null;
    if (!project?.localFolderPath) return null;
    const projectRoot = join(project.localFolderPath, DOTAGENTS_DIR);
    const key = `${scope.user}:${scope.project}:${scope.agent}`;
    let source = this.dotAgentsSources.get(key);
    if (!source) {
      source = new DotAgentsHookDefinitionSource({
        roots: async () => [
          { scope: 'project', root: projectRoot },
          { scope: 'user', root: resolveDotAgentsUserRoot() },
        ],
        owners: () => ({ user: scope.user, project: scope.project, agent: scope.agent }),
        resolveAgent: async (name) => (await this.dataSource.getRepository(AgentEntity).findOne({ where: { name } }))?.id ?? null,
      });
      if (this.dotAgentsSources.size > 64) this.dotAgentsSources.clear();
      this.dotAgentsSources.set(key, source);
    }
    return Promise.all((['user', 'project', 'agent'] as const).map((owner) => source.listForOwner(owner, scope[owner]))).then((items) => items.flat());
  }
}

function numberOrZero(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function withProvenance(event: HookRuntimeEvent, plan: ReturnType<EffectiveHookPlanResolver['resolve']>): HookRuntimeEvent {
  const definition = plan.definitions.find((candidate) => candidate.actions.some((action) => action.id === event.actionId));
  const action = definition?.actions.find((candidate) => candidate.id === event.actionId);
  if (!definition || !action) return event;
  const policy = action.failurePolicy as { kind?: string; actionId?: string };
  return {
    ...event,
    ...((action.config as { agent?: { id?: string } }).agent?.id === CONVERSATION_TITLER_AGENT_ID && plan.event === 'session_end'
      ? { metadata: { ...event.metadata, auxiliaryKind: 'conversation-title' as const, recoverableAction: 'rename-conversation' as const } }
      : {}),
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

function isProjectImprovement(action: RuntimeAction): boolean {
  return (
    action.config.kind === 'agent' &&
    (action.config.agent as { id?: string } | undefined)?.id === IMPROVEMENT_MANAGER_AGENT_ID &&
    action.config.memoryScope === 'project'
  );
}
