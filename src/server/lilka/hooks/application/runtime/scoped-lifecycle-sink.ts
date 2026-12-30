import { randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';
import type { GenerationRunHookDiagnosticsService } from '@/server/lilka/messages/domain/services/generation-run-hook-diagnostics.service';
import { type EmittableLifecycleEvent, resolveEventName, type StableLifecycleSink } from '@/server/lilka/messages/domain/services/stable-agent-lifecycle';
import { CONVERSATION_TITLER_AGENT_ID } from '@/server/shared/constants/conversation-titler.constants';
import { IMPROVEMENT_MANAGER_AGENT_ID } from '@/server/shared/constants/improvement-manager.constants';
import { isDefaultHooksDisabled } from '@/server/shared/helpers/cli-runtime-flags.helper';
import type { HookEventName } from '@/server/shared/hooks';
import { HookConfigurationRepository } from '../../domain/hook-configuration.repository';
import { IdleSkillReviewService } from '../../domain/services/idle-skill-review.service';
import { EffectiveHookPlanResolver, type HookPlanDefinition } from '../planning/effective-hook-plan-resolver';
import { type DotAgentsTsHookExecutorService, snapshotStateForInspection } from '../services/dotagents-ts-hook-executor.service';
import type { DotAgentsDeferredTask, DotAgentsMemoryRuntimeContract, DotAgentsMemoryTaskExecutor } from './dotagents-memory-runtime.contract';
import {
  type ActionExecutionResult,
  type HookMutationTrace,
  HookRuntimeCoordinator,
  type HookRuntimeEvent,
  type RuntimeAction,
} from './hook-runtime-coordinator';

type Scope = { user: string; project: string; agent: string };
type Captured = { definitions: HookPlanDefinition[]; scope: Scope };
const NO_OWNER = '00000000-0000-0000-0000-000000000000';
const MAX_CAPTURED_RUN_SCOPES = 256;
const MAX_SESSION_START_CONTEXT_BUFFERS = 256;

type BufferedContextEntry = { section: 'instructions' | 'memory' | 'knowledge' | 'files'; content: string };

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
  private readonly pendingSessionStartContext = new Map<string, BufferedContextEntry[]>();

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
    private readonly tsHookExecutor?: DotAgentsTsHookExecutorService,
    private readonly putHookContent?: (text: string) => string,
    private readonly buildHostCapabilities?: (capabilities: readonly string[], event: SinkLifecycleEvent) => Record<string, unknown>,
  ) {
    this.repository = new HookConfigurationRepository(dataSource);
  }

  async emit(event: EmittableLifecycleEvent): Promise<void> {
    await this.execute(event, {});
  }

  drainSessionStartContext(input: { runId?: string; conversationId?: string }): BufferedContextEntry[] {
    const drained: BufferedContextEntry[] = [];
    const seen = new Set<string>();
    const keys = [...(input.runId ? [`run:${input.runId}`] : []), ...(input.conversationId ? [`conv:${input.conversationId}`] : [])];
    for (const key of keys) {
      const entries = this.pendingSessionStartContext.get(key);
      if (!entries) continue;
      this.pendingSessionStartContext.delete(key);
      for (const entry of entries) {
        const dedupKey = `${entry.section}\0${entry.content}`;
        if (seen.has(dedupKey)) continue;
        seen.add(dedupKey);
        drained.push(entry);
      }
    }
    return drained;
  }

  private bufferSessionStartContext(event: SinkLifecycleEvent, runId: string, state: Record<string, unknown>): void {
    const appended = readBufferedAppendedContext(state);
    if (appended.length === 0) return;
    const keys = [`run:${runId}`, ...(event.conversationId ? [`conv:${event.conversationId}`] : [])];
    for (const key of keys) {
      const existing = this.pendingSessionStartContext.get(key) ?? [];
      this.pendingSessionStartContext.delete(key);
      this.pendingSessionStartContext.set(key, [...existing, ...appended]);
      if (this.pendingSessionStartContext.size > MAX_SESSION_START_CONTEXT_BUFFERS) {
        const oldest = this.pendingSessionStartContext.keys().next().value;
        if (oldest !== undefined) this.pendingSessionStartContext.delete(oldest);
      }
    }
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
    if (isInternalHookContextActive()) return initialState;
    const runId = event.runId ?? event.operationId;
    if ((event.trigger ?? 'conversation') === 'conversation' && !event.parentRunId) {
      if (event.boundary === 'run' && event.phase === 'before') this.idleReviews?.activity(runId, true);
      else if (event.phase === 'before') this.idleReviews?.activity(runId, false);
      if (event.boundary === 'run' && ['after', 'error', 'cancel'].includes(event.phase)) this.idleReviews?.finished(runId);
    }
    const activityGeneration = this.idleReviews?.generation;
    const eventName = event.eventName ?? resolveEventName(event.boundary, event.phase, event);
    if (!eventName) {
      this.releaseCompletedRun(eventName, runId);
      await this.onBoundary?.(event);
      return initialState;
    }
    let state = initialState;
    const resolvedEvent: SinkLifecycleEvent = { ...event, eventName };
    const defaultHooksDisabled = isDefaultHooksDisabled();
    const lilkaHooksActive = Boolean(await this.tsHookExecutor?.isHookPackActive?.(resolvedEvent, 'lilka-hooks').catch(() => false));
    if (this.memoryRuntime && !lilkaHooksActive && !defaultHooksDisabled) {
      const beforeMemory = snapshotStateForInspection(eventName, resolvedEvent, state);
      const beforeMemoryList = readMemorySections(state);
      const memoryStartedAt = Date.now();
      const memory = await this.memoryRuntime.run({
        eventName,
        ...(event.stationHarness ? { stationHarness: event.stationHarness } : {}),
        projectId: event.projectId,
        conversationId: event.conversationId,
        runId,
        toolName: event.toolName,
        toolInput: isRecord(initialState.toolInput) ? initialState.toolInput : undefined,
        state: initialState,
      });
      state = memory.toolInput ? { ...memory.state, toolInput: memory.toolInput } : memory.state;
      const afterMemoryList = readMemorySections(state);
      const addedMemory = afterMemoryList.slice(beforeMemoryList.length);
      const memoryMutations: HookMutationTrace[] = addedMemory.map((content) => ({
        kind: 'memory.inject',
        section: 'memory',
        content: content.slice(0, 8_000),
        charsAdded: content.length,
      }));
      if (memory.toolInput) {
        memoryMutations.push({
          kind: 'tool.input.patch',
          patchedKeys: Object.keys(memory.toolInput),
          before: beforeMemory.toolInput,
          after: memory.toolInput,
        });
      }
      if (memoryMutations.length > 0 && this.onEvent) {
        const afterMemory = snapshotStateForInspection(eventName, resolvedEvent, state);
        await this.onEvent(
          {
            hookExecutionId: `memory-runtime:${runId}:${eventName}:${randomUUID()}`,
            actionExecutionId: randomUUID(),
            actionId: 'memory-runtime',
            planRevision: 'dotagents-memory',
            event: eventName,
            status: 'completed',
            attempt: 1,
            condition: { expression: 'always', matched: true },
            effectTypes: memoryMutations.map((m) => m.kind),
            timingMs: Math.max(0, Date.now() - memoryStartedAt),
            identity: { agentId: event.agentId, taskId: event.taskId },
            metadata: {
              inspection: {
                hookRef: '.agents/memories',
                hookName: 'Memory Runtime',
                eventName,
                outcome: 'injected',
                before: beforeMemory,
                after: afterMemory,
                mutations: memoryMutations,
              },
            },
            errorCode: null,
            cancellationReason: null,
            provenance: {
              sourceScope: 'dotagents',
              resolutionReason: 'memory-runtime',
              order: 0,
              tieBreak: 'memory-runtime',
              executor: 'memory-runtime',
              failurePolicy: 'continue',
              fallback: null,
            },
          },
          resolvedEvent,
        );
      }
    }
    const captured = await this.captureForEvent(event, runId);
    const shouldSkipDefaultTsPack = defaultHooksDisabled && lilkaHooksActive;
    if (this.tsHookExecutor && !shouldSkipDefaultTsPack) {
      const tsOutcome = await this.tsHookExecutor.executeForEvent({
        eventName,
        event: resolvedEvent,
        state,
        putContent: this.putHookContent,
        buildHostCapabilities: this.buildHostCapabilities ? (capabilities) => this.buildHostCapabilities!(capabilities, resolvedEvent) : undefined,
      });
      state = tsOutcome.state;
      if (eventName === 'session_start') {
        this.bufferSessionStartContext(resolvedEvent, runId, state);
      }
      if (this.onEvent && tsOutcome.traces.length > 0) {
        for (let idx = 0; idx < tsOutcome.traces.length; idx += 1) {
          const trace = tsOutcome.traces[idx]!;
          await this.onEvent(
            {
              hookExecutionId: `ts-hook:${runId}:${trace.hookRef}:${randomUUID()}`,
              actionExecutionId: randomUUID(),
              actionId: trace.hookRef,
              planRevision: 'dotagents-ts',
              event: eventName,
              status: trace.status,
              attempt: trace.attempt,
              condition: { expression: 'match', matched: true },
              effectTypes: trace.effectTypes,
              timingMs: trace.timingMs,
              identity: { agentId: event.agentId, taskId: event.taskId },
              metadata: { inspection: trace.inspection },
              errorCode: trace.error ?? null,
              cancellationReason: null,
              provenance: {
                sourceScope: 'dotagents',
                resolutionReason: 'ts-hook',
                order: idx + 1,
                tieBreak: trace.hookRef,
                executor: 'dotagents-ts',
                failurePolicy: 'continue',
                fallback: null,
              },
            },
            resolvedEvent,
          );
        }
      }
      if (tsOutcome.blocked) {
        this.releaseCompletedRun(eventName, runId);
        await this.onBoundary?.(resolvedEvent);
        return state;
      }
    }
    const deferred = Array.isArray(state.dotAgentsDeferredTasks) ? (state.dotAgentsDeferredTasks as DotAgentsDeferredTask[]) : [];
    if (this.memoryTasks && deferred.length > 0) {
      await this.memoryTasks.execute(deferred, resolvedEvent, captured.scope, state);
    }
    const plan = structuredClone(await this.resolvePlan(eventName, resolvedEvent, state, captured, defaultHooksDisabled));
    if ((lilkaHooksActive || defaultHooksDisabled) && plan?.definitions.length) {
      plan.definitions = filterPlanDefinitions(plan.definitions, eventName, lilkaHooksActive, defaultHooksDisabled);
    }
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
    if (this.captured.size >= MAX_CAPTURED_RUN_SCOPES) {
      const oldestKey = this.captured.keys().next().value;
      if (oldestKey !== undefined) this.captured.delete(oldestKey);
    }
    this.captured.set(scopeKey, captured);
    return captured;
  }

  private buildPlanMetadata(event: SinkLifecycleEvent, state: Record<string, unknown>): Record<string, unknown> {
    const toolErrorCount = event.toolErrorCount ?? (event.runId ? (this.runDiagnostics?.toolErrors(event.runId) ?? 0) : numberOrZero(state.toolErrorCount));
    const contextObj = isRecord(state.context) ? state.context : {};
    return {
      trigger: { kind: event.trigger ?? 'conversation' },
      operation: { kind: event.operationKind ?? event.boundary },
      tool: { name: event.toolName, status: event.toolStatus },
      conversation: {
        userMessageCount: event.userMessageCount ?? numberOrZero(state.userMessageCount),
        toolErrorCount,
      },
      context: {
        ...contextObj,
        tokenCount: typeof contextObj.tokenCount === 'number' ? contextObj.tokenCount : 0,
      },
    };
  }

  private async resolvePlan(
    eventName: HookEventName,
    event: SinkLifecycleEvent,
    state: Record<string, unknown>,
    captured: Captured,
    defaultHooksDisabled = false,
  ) {
    const definitions = defaultHooksDisabled ? captured.definitions.filter((definition) => !isDefaultSeededDbDefinition(definition)) : captured.definitions;
    return this.resolver.resolve({
      event: eventName,
      owners: captured.scope,
      metadata: this.buildPlanMetadata(event, state),
      definitions,
    });
  }

  private releaseCompletedRun(eventName: HookEventName | null, runId: string): void {
    // A run completes on its terminal event (session/subagent stop or cancel).
    // run_cancel may arrive without a mapped eventName only when the boundary is
    // not `run`; guard on the resolved name.
    const terminal = eventName === 'session_end' || eventName === 'subagent_stop' || eventName === 'run_cancel' || eventName === 'turn_interrupt';
    if (!terminal) return;
    this.runDiagnostics?.clear(runId);
    this.pendingSessionStartContext.delete(`run:${runId}`);
    for (const key of this.captured.keys()) if (key.startsWith(`${runId}:`)) this.captured.delete(key);
  }

  private async capture(scope: Scope): Promise<Captured> {
    const definitions = (await Promise.all((['user', 'project', 'agent'] as const).map((owner) => this.repository.listForOwner(owner, scope[owner])))).flat();
    return { definitions: structuredClone(definitions as HookPlanDefinition[]), scope };
  }
}

function numberOrZero(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function isInternalHookContextActive(): boolean {
  if (process.env.LILKA_INTERNAL === '1' || process.env.DOTAGENTS_INTERNAL === '1') return true;
  const als = (globalThis as Record<symbol, { getStore?: () => unknown } | undefined>)[Symbol.for('lilka.hooks.dotagents.internalExecutionAls')];
  return als?.getStore?.() === true;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readMemorySections(state: Record<string, unknown>): string[] {
  const ctx = isRecord(state.context) ? state.context : null;
  const sections = ctx && isRecord(ctx.sections) ? ctx.sections : null;
  const list = sections?.memory;
  return Array.isArray(list) ? list.filter((item): item is string => typeof item === 'string') : [];
}

function readBufferedAppendedContext(state: Record<string, unknown>): BufferedContextEntry[] {
  if (!Array.isArray(state.dotAgentsAppendedContext)) return [];
  const entries: BufferedContextEntry[] = [];
  for (const item of state.dotAgentsAppendedContext) {
    if (!isRecord(item)) continue;
    const section = item.section;
    const content = item.content;
    if (
      (section === 'instructions' || section === 'memory' || section === 'knowledge' || section === 'files') &&
      typeof content === 'string' &&
      content.trim().length > 0
    ) {
      entries.push({ section, content });
    }
  }
  return entries;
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

const LEGACY_MEMORY_RETRIEVAL_IDS = new Set(['project-chronicles', 'agents-md', 'user-memory', 'project-memory']);

function isDefaultSeededDbDefinition(definition: HookPlanDefinition): boolean {
  const source = (definition as HookPlanDefinition & { migrationSource?: { kind?: string } | null }).migrationSource;
  if (!source?.kind || !source.kind.startsWith('lilkagent-')) return false;
  return !source.kind.startsWith('lilkagent-compression');
}

function isDefaultSystemAction(action: RuntimeAction, eventName: HookEventName): boolean {
  if (isSupersededByLilkaHooks(action, eventName)) return true;
  if (eventName === 'session_end' && action.config.kind === 'agent') {
    const agentId = (action.config.agent as { id?: string } | undefined)?.id;
    return agentId === CONVERSATION_TITLER_AGENT_ID;
  }
  return false;
}

function filterPlanDefinitions<T extends { actions: RuntimeAction[] }>(
  definitions: T[],
  eventName: HookEventName,
  lilkaHooksActive: boolean,
  defaultHooksDisabled: boolean,
): T[] {
  return definitions
    .map((definition) => ({
      ...definition,
      actions: definition.actions.filter((action) => {
        if (defaultHooksDisabled && isDefaultSystemAction(action, eventName)) return false;
        if (lilkaHooksActive && isSupersededByLilkaHooks(action, eventName)) return false;
        return true;
      }),
    }))
    .filter((definition) => definition.actions.length > 0);
}

const SUPERSEDED_IMPROVEMENT_EVENTS = new Set<HookEventName>(['tool_calling_error', 'session_end']);

function readActionTargetId(action: RuntimeAction, key: 'transform' | 'source' | 'agent'): string {
  const target = action.config[key] as { id?: string } | undefined;
  return target?.id ?? '';
}

function isSupersededByLilkaHooks(action: RuntimeAction, eventName: HookEventName): boolean {
  switch (action.config.kind) {
    case 'transform':
      return readActionTargetId(action, 'transform') === 'memory-extraction';
    case 'retrieval':
      return LEGACY_MEMORY_RETRIEVAL_IDS.has(readActionTargetId(action, 'source'));
    case 'agent':
      return SUPERSEDED_IMPROVEMENT_EVENTS.has(eventName) && readActionTargetId(action, 'agent') === IMPROVEMENT_MANAGER_AGENT_ID;
    default:
      return false;
  }
}
