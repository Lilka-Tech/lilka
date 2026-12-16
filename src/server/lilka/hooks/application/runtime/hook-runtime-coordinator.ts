import { randomUUID } from 'node:crypto';
import { type ActionFailurePolicy, type HookEffect, HookEffectForEventSchema, type HookEventName } from '@/server/shared/hooks';

type JsonObject = Record<string, unknown>;

export interface RuntimeAction {
  id: string;
  revision?: number;
  applicable: boolean;
  enabled?: boolean;
  /** Joins the previous action in the same parallel group. */
  parallel?: boolean;
  expression: string;
  config: Record<string, unknown>;
  failurePolicy: ActionFailurePolicy | Record<string, unknown>;
}

export interface RuntimePlan {
  event: HookEventName;
  revision: string;
  definitions: Array<{ id: string; actions: RuntimeAction[] }>;
}

export interface HookMutationTrace {
  kind: 'context.append' | 'context.replace' | 'tool.input.patch' | 'tool.output.patch' | 'metadata.patch' | 'memory.inject' | 'block' | 'reaction.dispatch';
  section?: string;
  target?: string;
  content?: string;
  charsAdded?: number;
  patchedKeys?: string[];
  before?: unknown;
  after?: unknown;
  reason?: string;
  recovered?: boolean;
}

export interface HookInspectionMetadata {
  hookRef: string;
  hookName: string;
  eventName: string;
  outcome: 'passed' | 'mutated' | 'injected' | 'blocked' | 'failed' | 'skipped';
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  mutations: HookMutationTrace[];
  rawResult?: unknown;
  error?: string;
}

export interface ActionExecutionResult {
  effects?: HookEffect[];
  identity?: { agentId?: string; engineId?: string; toolId?: string; taskId?: string };
  metadata?: {
    memoryWarnings?: Array<{ scopeType: string; scopeId: string; reason: string }>;
    fileId?: string | null;
    cacheDecision?: string;
    auxiliaryKind?: 'conversation-title';
    recoverableAction?: 'rename-conversation';
    inspection?: HookInspectionMetadata;
  };
}

export interface HookRuntimeEvent {
  hookExecutionId: string;
  actionExecutionId: string | null;
  actionId: string | null;
  planRevision: string;
  event: HookEventName;
  status: 'started' | 'skipped' | 'completed' | 'failed' | 'cancelled' | 'reaction_failed';
  attempt: number;
  condition: { expression: string; matched: boolean } | null;
  effectTypes: string[];
  timingMs?: number;
  identity: { agentId?: string; engineId?: string; toolId?: string; taskId?: string };
  metadata?: {
    memoryWarnings?: Array<{ scopeType: string; scopeId: string; reason: string }>;
    fileId?: string | null;
    cacheDecision?: string;
    auxiliaryKind?: 'conversation-title';
    recoverableAction?: 'rename-conversation';
    inspection?: HookInspectionMetadata;
  };
  errorCode: string | null;
  cancellationReason: string | null;
  provenance?: {
    sourceScope: string;
    resolutionReason: string;
    order: number;
    tieBreak: string;
    executor: string;
    failurePolicy: string;
    fallback: string | null;
  };
}

export class HookRuntimeError extends Error {
  constructor(
    readonly code: string,
    readonly actionExecutionId: string,
    message = code,
  ) {
    super(message);
  }
}

interface ExecuteInput {
  plan: RuntimePlan;
  state: JsonObject;
  executeAction: (action: RuntimeAction, context: { attempt: number; signal?: AbortSignal; state: JsonObject }) => Promise<ActionExecutionResult>;
  signal?: AbortSignal;
  cancellationReason?: () => string | undefined;
  onEvent?: (event: HookRuntimeEvent) => void | Promise<void>;
  sleep?: (milliseconds: number) => Promise<void>;
  asynchronousReaction?: boolean;
}

export class HookRuntimeCoordinator {
  async execute(input: ExecuteInput): Promise<{ state: JsonObject; events: HookRuntimeEvent[] }> {
    const state = structuredClone(input.state);
    const events: HookRuntimeEvent[] = [];
    const hookExecutionId = randomUUID();
    const planRevision = input.plan.revision;
    const actions = input.plan.definitions.flatMap((definition) => definition.actions);
    const byId = new Map(actions.map((action) => [action.id, action]));
    const consumedFallbacks = new Set<string>();
    const startedAt = new Map<string, number>();
    const emit = async (event: HookRuntimeEvent) => {
      const key = `${event.actionExecutionId ?? event.actionId}:${event.attempt}`;
      if (event.status === 'started') startedAt.set(key, performance.now());
      const start = startedAt.get(key);
      const timed = { ...event, timingMs: start === undefined ? undefined : Math.max(0, Math.round(performance.now() - start)) };
      events.push(timed);
      try {
        await input.onEvent?.(timed);
      } catch {
        // Persistence failure does not establish action failure. Retrying here can
        // repeat a side effect whose completion event was the only failed write.
        throw new HookRuntimeError('HOOK_EVENT_PERSISTENCE_FAILED', event.actionExecutionId ?? hookExecutionId);
      }
    };

    const run = async (action: RuntimeAction) => {
      if (consumedFallbacks.has(action.id)) return;
      if (!action.applicable) {
        await emit(this.event(input.plan, hookExecutionId, action, null, 'skipped', 0, [], null, null, {}));
        return;
      }
      await this.executeWithPolicy(action, byId, state, input, hookExecutionId, planRevision, emit, new Set(), consumedFallbacks);
    };

    // Steps run in order. Consecutive steps flagged `parallel` form one group
    // and complete together before the next sequential step starts. Groups never
    // cross definition boundaries: each hook keeps its own execution semantics.
    for (const definition of input.plan.definitions) {
      const definitionActions = definition.actions;
      for (let index = 0; index < definitionActions.length; ) {
        const group = [definitionActions[index]];
        index += 1;
        while (index < definitionActions.length && definitionActions[index].parallel) {
          group.push(definitionActions[index]);
          index += 1;
        }
        if (group.length === 1) {
          await run(group[0]);
          continue;
        }
        await Promise.all(group.map((action) => run(action)));
      }
    }
    return { state, events };
  }

  private async executeWithPolicy(
    action: RuntimeAction,
    actions: Map<string, RuntimeAction>,
    state: JsonObject,
    input: ExecuteInput,
    hookExecutionId: string,
    planRevision: string,
    emit: (event: HookRuntimeEvent) => Promise<void>,
    visited: Set<string>,
    consumedFallbacks: Set<string>,
  ): Promise<void> {
    if (visited.has(action.id)) throw new Error('HOOK_FALLBACK_CYCLE');
    const actionExecutionId = randomUUID();
    const policy = action.failurePolicy as ActionFailurePolicy;
    const attempts = policy.kind === 'retry' ? policy.maxAttempts : 1;
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      await this.assertNotCancelled(action, input, hookExecutionId, actionExecutionId, planRevision, attempt, emit);
      try {
        await this.executeAttempt(action, state, input, hookExecutionId, actionExecutionId, planRevision, attempt, emit);
        return;
      } catch (error) {
        const outcome = await this.handleAttemptError({
          error,
          action,
          actions,
          state,
          input,
          hookExecutionId,
          actionExecutionId,
          planRevision,
          attempt,
          attempts,
          emit,
          visited,
          consumedFallbacks,
        });
        if (outcome === 'return') return;
      }
    }
  }

  private async assertNotCancelled(
    action: RuntimeAction,
    input: ExecuteInput,
    hookExecutionId: string,
    actionExecutionId: string,
    planRevision: string,
    attempt: number,
    emit: (event: HookRuntimeEvent) => Promise<void>,
  ): Promise<void> {
    const reason = this.cancellation(input);
    if (!reason) return;
    await emit(this.event(input.plan, hookExecutionId, action, actionExecutionId, 'cancelled', attempt, [], null, reason, {}, planRevision));
    throw new HookRuntimeError('HOOK_EXECUTION_CANCELLED', actionExecutionId, reason);
  }

  private async handleAttemptError(context: {
    error: unknown;
    action: RuntimeAction;
    actions: Map<string, RuntimeAction>;
    state: JsonObject;
    input: ExecuteInput;
    hookExecutionId: string;
    actionExecutionId: string;
    planRevision: string;
    attempt: number;
    attempts: number;
    emit: (event: HookRuntimeEvent) => Promise<void>;
    visited: Set<string>;
    consumedFallbacks: Set<string>;
  }): Promise<'retry' | 'return'> {
    const { action, input, hookExecutionId, actionExecutionId, planRevision, attempt, emit } = context;
    if (context.error instanceof HookRuntimeError && ['HOOK_EXECUTION_CANCELLED', 'HOOK_EVENT_PERSISTENCE_FAILED'].includes(context.error.code))
      throw context.error;
    await this.assertNotCancelled(action, input, hookExecutionId, actionExecutionId, planRevision, attempt, emit);
    const outcome = await this.handleFailure(context.error, action, input, hookExecutionId, actionExecutionId, planRevision, attempt, emit);
    if (outcome === 'return') return 'return';
    const policy = action.failurePolicy as ActionFailurePolicy;
    if (policy.kind === 'fallback') {
      await this.executeFallback(
        policy,
        action,
        context.actions,
        context.state,
        input,
        hookExecutionId,
        planRevision,
        emit,
        context.visited,
        context.consumedFallbacks,
        actionExecutionId,
      );
      return 'return';
    }
    if (policy.kind === 'retry' && attempt < context.attempts) {
      if (policy.delayMs > 0) await (input.sleep ?? defaultSleep)(policy.delayMs);
      return 'retry';
    }
    throw new HookRuntimeError(stableErrorCode(context.error), actionExecutionId);
  }

  private async executeAttempt(
    action: RuntimeAction,
    state: JsonObject,
    input: ExecuteInput,
    hookExecutionId: string,
    actionExecutionId: string,
    planRevision: string,
    attempt: number,
    emit: (event: HookRuntimeEvent) => Promise<void>,
  ): Promise<void> {
    await emit(this.event(input.plan, hookExecutionId, action, actionExecutionId, 'started', attempt, [], null, null, {}, planRevision));
    await this.assertNotCancelled(action, input, hookExecutionId, actionExecutionId, planRevision, attempt, emit);
    const result = await input.executeAction(action, { attempt, signal: input.signal, state: structuredClone(state) });
    await this.assertNotCancelled(action, input, hookExecutionId, actionExecutionId, planRevision, attempt, emit);
    replaceObject(state, this.applyEffectsAtomically(input.plan.event, state, result.effects ?? []));
    await emit({
      ...this.event(
        input.plan,
        hookExecutionId,
        action,
        actionExecutionId,
        'completed',
        attempt,
        result.effects ?? [],
        null,
        null,
        result.identity ?? {},
        planRevision,
      ),
      ...(result.metadata ? { metadata: result.metadata } : {}),
    });
  }

  private async handleFailure(
    error: unknown,
    action: RuntimeAction,
    input: ExecuteInput,
    hookExecutionId: string,
    actionExecutionId: string,
    planRevision: string,
    attempt: number,
    emit: (event: HookRuntimeEvent) => Promise<void>,
  ): Promise<'continue' | 'return'> {
    const code = stableErrorCode(error);
    const status = input.asynchronousReaction ? 'reaction_failed' : 'failed';
    await emit(this.event(input.plan, hookExecutionId, action, actionExecutionId, status, attempt, [], code, null, {}, planRevision));
    if (input.asynchronousReaction || (action.failurePolicy as ActionFailurePolicy).kind === 'continue') return 'return';
    return 'continue';
  }

  private async executeFallback(
    policy: Extract<ActionFailurePolicy, { kind: 'fallback' }>,
    action: RuntimeAction,
    actions: Map<string, RuntimeAction>,
    state: JsonObject,
    input: ExecuteInput,
    hookExecutionId: string,
    planRevision: string,
    emit: (event: HookRuntimeEvent) => Promise<void>,
    visited: Set<string>,
    consumedFallbacks: Set<string>,
    actionExecutionId: string,
  ): Promise<void> {
    const fallback = actions.get(policy.actionId);
    if (!fallback) throw new HookRuntimeError('HOOK_FALLBACK_NOT_FOUND', actionExecutionId);
    // A fallback bypasses its normal condition because failure is its trigger.
    // Explicit disabling always wins, including for recovery actions.
    if (fallback.enabled === false) throw new HookRuntimeError('HOOK_FALLBACK_DISABLED', actionExecutionId);
    consumedFallbacks.add(fallback.id);
    await this.executeWithPolicy(fallback, actions, state, input, hookExecutionId, planRevision, emit, new Set([...visited, action.id]), consumedFallbacks);
  }

  private applyEffectsAtomically(event: HookEventName, state: JsonObject, effects: HookEffect[]): JsonObject {
    for (const effect of effects) HookEffectForEventSchema.parse({ event, effect });
    const next = structuredClone(state);
    for (const effect of effects) applyEffect(next, effect);
    return next;
  }

  private cancellation(input: ExecuteInput): string | null {
    if (!input.signal?.aborted) return null;
    return input.cancellationReason?.() ?? (typeof input.signal.reason === 'string' ? input.signal.reason : 'cancelled');
  }

  private event(
    plan: RuntimePlan,
    hookExecutionId: string,
    action: RuntimeAction,
    actionExecutionId: string | null,
    status: HookRuntimeEvent['status'],
    attempt: number,
    effects: HookEffect[],
    errorCode: string | null,
    cancellationReason: string | null,
    identity: HookRuntimeEvent['identity'],
    planRevision = plan.revision,
  ): HookRuntimeEvent {
    return {
      hookExecutionId,
      actionExecutionId,
      actionId: action.id,
      planRevision,
      event: plan.event,
      status,
      attempt,
      condition: { expression: action.expression, matched: action.applicable },
      effectTypes: effects.map((effect) => effect.type),
      identity: { ...identity },
      errorCode,
      cancellationReason,
    };
  }
}

function applyEffect(state: JsonObject, effect: HookEffect): void {
  if (effect.type === 'context.append') {
    const context = objectAt(state, 'context');
    const sections = objectAt(context, 'sections');
    const values = Array.isArray(sections[effect.section]) ? (sections[effect.section] as unknown[]) : [];
    sections[effect.section] = [...values, effect.contentRef];
    const ordered = Array.isArray(context.orderedRefs) ? (context.orderedRefs as unknown[]) : [];
    context.orderedRefs = [...ordered, { section: effect.section, contentRef: effect.contentRef }];
    return;
  }
  if (effect.type === 'context.replace') objectAt(state, 'context')[effect.target] = effect.contentRef;
  else if (effect.type === 'reaction.dispatch') objectAt(state, 'reaction').dispatchId = effect.dispatchId;
  else
    applyPatch(
      objectAt(state, effect.type.startsWith('tool.input') ? 'toolInput' : effect.type.startsWith('tool.output') ? 'toolOutput' : 'runMetadata'),
      effect.patch,
    );
}

function objectAt(parent: JsonObject, key: string): JsonObject {
  const value = parent[key];
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as JsonObject;
  const created = {};
  parent[key] = created;
  return created;
}

function applyPatch(target: JsonObject, patch: Array<{ op: 'add' | 'replace' | 'remove'; path: string; value?: unknown }>): void {
  for (const operation of patch) {
    const keys = operation.path
      .slice(1)
      .split('/')
      .map((key) => key.replaceAll('~1', '/').replaceAll('~0', '~'));
    let owner = target;
    for (const key of keys.slice(0, -1)) owner = objectAt(owner, key);
    const key = keys.at(-1);
    if (!key) throw new Error('HOOK_EFFECT_INVALID_PATH');
    if (operation.op === 'remove') delete owner[key];
    else owner[key] = structuredClone(operation.value);
  }
}

function replaceObject(target: JsonObject, source: JsonObject): void {
  for (const key of Object.keys(target)) delete target[key];
  Object.assign(target, source);
}

function stableErrorCode(error: unknown): string {
  if (error instanceof HookRuntimeError) return error.code;
  if (error instanceof Error && /^[A-Z][A-Z0-9_]+$/.test(error.message)) return error.message;
  return 'HOOK_ACTION_FAILED';
}

function defaultSleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
