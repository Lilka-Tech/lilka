import { randomUUID } from 'node:crypto';
import { Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import type { DataSource } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { EmittableLifecycleEvent } from '@/server/lilka/messages/domain/services/stable-agent-lifecycle';
import { DotAgentsRuntimeContextFactory } from '@/server/lilka/models/application/services/dotagents-runtime-context.factory';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { type HookEffect, HookEffectForEventSchema, type HookEventName } from '@/server/shared/hooks';
import type { UUID } from '@/server/shared/types/uuid';
import type { AnyDefinedHook, DotAgentsHookEventName } from '@/shared/dotagents-sdk';
import type { HookInspectionMetadata, HookMutationTrace } from '../runtime/hook-runtime-coordinator';
import { DotAgentsHookLoaderService } from './dotagents-hook-loader.service';

export interface TsHookExecutionTrace {
  hookRef: string;
  hookName: string;
  eventName: HookEventName;
  status: 'completed' | 'failed';
  outcome: HookInspectionMetadata['outcome'];
  timingMs: number;
  attempt: number;
  effectTypes: string[];
  inspection: HookInspectionMetadata;
  error?: string;
}

export interface TsHookExecutionOutcome {
  state: Record<string, unknown>;
  effects: HookEffect[];
  blocked?: { reason: string; hookRef: string };
  diagnostics: Array<{ ref: string; code: string; message: string }>;
  traces: TsHookExecutionTrace[];
}

/**
 * Executes TS-first DotAgents hooks (`defineHook(...)`) bound to an agent for a
 * lifecycle event, injecting the exact same agnostic `DotAgentsContext` shared
 * with tools (required `model`, optional `supportModel` and `decisions`).
 */
@Injectable()
export class DotAgentsTsHookExecutorService {
  private readonly pendingAsyncTasks = new Set<Promise<void>>();

  constructor(
    @InjectPinoLogger(DotAgentsTsHookExecutorService.name) private readonly logger: PinoLogger,
    private readonly hookLoader: DotAgentsHookLoaderService,
    private readonly contextFactory: DotAgentsRuntimeContextFactory,
    @Optional() @InjectDataSource() private readonly dataSource?: DataSource,
  ) {}

  async waitForPendingAsyncHooks(): Promise<void> {
    while (this.pendingAsyncTasks.size > 0) {
      await Promise.allSettled([...this.pendingAsyncTasks]);
    }
  }

  async isHookPackActive(event: EmittableLifecycleEvent, packSlug: string): Promise<boolean> {
    const agentName = await this.resolveAgentName(event);
    if (!agentName) return false;
    if (typeof this.hookLoader.readAgentBindings !== 'function') return false;
    const bindings = await this.hookLoader.readAgentBindings({
      projectId: event.projectId ?? null,
      agentName,
    });
    return bindings?.hookPack === packSlug;
  }

  async executeForEvent(input: {
    eventName: HookEventName;
    event: EmittableLifecycleEvent;
    state: Record<string, unknown>;
    putContent?: (text: string) => string;
    buildHostCapabilities?: (capabilities: readonly string[]) => Record<string, unknown>;
  }): Promise<TsHookExecutionOutcome> {
    if (isInternalHookExecutionBypassed()) {
      return { state: input.state, effects: [], diagnostics: [], traces: [] };
    }
    const agentName = await this.resolveAgentName(input.event);
    if (!agentName) {
      return { state: input.state, effects: [], diagnostics: [], traces: [] };
    }

    const { hooks, diagnostics } = await this.hookLoader.resolveHooksForAgentEvent({
      projectId: input.event.projectId ?? null,
      agentName,
      event: input.eventName,
    });

    const state = structuredClone(input.state);
    const effects: HookEffect[] = [];
    const allDiagnostics = [...diagnostics];
    const traces: TsHookExecutionTrace[] = [];

    if (hooks.length === 0) {
      return { state, effects, diagnostics: allDiagnostics, traces };
    }

    const projectRoot = await this.resolveProjectRoot(input.event.projectId ?? null);
    const turnDetails =
      input.eventName === 'agent_message_after' || input.eventName === 'session_end'
        ? await this.resolveTurnDetails(input.event.conversationId ?? null, state)
        : null;

    for (const entry of hooks) {
      const payload = buildTypedPayload(input.eventName, input.event, state, turnDetails);
      if (!matchesFilter(entry.hook, payload)) continue;

      const beforeSnapshot = snapshotStateForInspection(input.eventName, input.event, state);
      const startedAt = Date.now();

      const host = entry.hook.capabilities.length > 0 ? (input.buildHostCapabilities?.(entry.hook.capabilities) ?? {}) : {};
      const actor = input.event.actor ?? {
        kind: input.event.parentRunId ? ('subagent' as const) : ('agent' as const),
        id: input.event.agentId ?? 'anonymous',
        name: agentName,
        depth: input.event.parentRunId ? 1 : 0,
        ...(input.event.parentRunId ? { parentRunId: input.event.parentRunId } : {}),
      };

      const mergedHookModels =
        entry.packModels || entry.hook.models
          ? {
              ...entry.packModels,
              ...entry.hook.models,
            }
          : null;

      const ctx = await this.contextFactory.build({
        projectId: input.event.projectId ?? null,
        agentId: input.event.agentId ?? null,
        agentName,
        conversationId: input.event.conversationId ?? null,
        taskId: input.event.taskId ?? null,
        runId: input.event.runId ?? null,
        principal: input.event.userId ?? null,
        projectRoot,
        agentsRoot: entry.scopeRoot,
        cwd: projectRoot,
        signal: entry.hook.async ? undefined : input.event.signal,
        activeModel: input.event.activeModel ?? null,
        supportModel: input.event.supportModel ?? null,
        agentModels: input.event.agentModels ?? null,
        hookModels: mergedHookModels,
        actor,
        host,
        allowUnavailableModel: true,
      });

      if (entry.hook.async) {
        const backgroundTask = this.runWithPolicy(entry.hook, entry.ref, payload, ctx)
          .then((bgOutcome) => {
            if (bgOutcome.error) {
              this.logger.warn({ ref: entry.ref, error: bgOutcome.error }, 'Async DotAgents TS hook failed');
            }
          })
          .catch((error) => {
            this.logger.warn({ ref: entry.ref, error: error instanceof Error ? error.message : String(error) }, 'Async DotAgents TS hook rejected');
          })
          .finally(() => {
            this.pendingAsyncTasks.delete(backgroundTask);
          });
        this.pendingAsyncTasks.add(backgroundTask);
        traces.push({
          hookRef: entry.ref,
          hookName: entry.hook.name || entry.ref,
          eventName: input.eventName,
          status: 'completed',
          outcome: 'passed',
          timingMs: Math.max(0, Date.now() - startedAt),
          attempt: 1,
          effectTypes: [],
          inspection: {
            hookRef: entry.ref,
            hookName: entry.hook.name || entry.ref,
            eventName: input.eventName,
            outcome: 'passed',
            before: beforeSnapshot,
            after: beforeSnapshot,
            mutations: [],
          },
        });
        continue;
      }

      const outcome = await this.runWithPolicy(entry.hook, entry.ref, payload, ctx);
      const timingMs = Math.max(0, Date.now() - startedAt);
      if (outcome.error) {
        allDiagnostics.push({ ref: entry.ref, code: 'HOOK_EXECUTION_FAILED', message: outcome.error });
        const afterSnapshot = snapshotStateForInspection(input.eventName, input.event, state);
        traces.push({
          hookRef: entry.ref,
          hookName: entry.hook.name || entry.ref,
          eventName: input.eventName,
          status: 'failed',
          outcome: 'failed',
          timingMs,
          attempt: outcome.attempts,
          effectTypes: [],
          error: outcome.error,
          inspection: {
            hookRef: entry.ref,
            hookName: entry.hook.name || entry.ref,
            eventName: input.eventName,
            outcome: 'failed',
            before: beforeSnapshot,
            after: afterSnapshot,
            mutations: [],
            error: outcome.error,
          },
        });
        if (entry.hook.onFailure === 'stop') {
          throw new Error(`DOTAGENTS_HOOK_FAILED:${entry.ref}:${outcome.error}`);
        }
        continue;
      }

      const applied = applyHookResult({
        eventName: input.eventName,
        hookRef: entry.ref,
        result: outcome.value,
        state,
        putContent: input.putContent,
      });
      effects.push(...applied.effects);
      const afterSnapshot = snapshotStateForInspection(input.eventName, input.event, state);
      const inspectionOutcome: HookInspectionMetadata['outcome'] = applied.blocked
        ? 'blocked'
        : applied.mutations.some((m) => m.kind === 'context.append' || m.kind === 'memory.inject')
          ? 'injected'
          : applied.mutations.length > 0
            ? 'mutated'
            : 'passed';

      traces.push({
        hookRef: entry.ref,
        hookName: entry.hook.name || entry.ref,
        eventName: input.eventName,
        status: 'completed',
        outcome: inspectionOutcome,
        timingMs,
        attempt: outcome.attempts,
        effectTypes: applied.effects.map((e) => e.type),
        inspection: {
          hookRef: entry.ref,
          hookName: entry.hook.name || entry.ref,
          eventName: input.eventName,
          outcome: inspectionOutcome,
          before: beforeSnapshot,
          after: afterSnapshot,
          mutations: applied.mutations,
          ...(outcome.value !== undefined ? { rawResult: boundInspectionValue(outcome.value) } : {}),
        },
      });

      if (applied.blocked) {
        return { state, effects, blocked: applied.blocked, diagnostics: allDiagnostics, traces };
      }
    }

    return { state, effects, diagnostics: allDiagnostics, traces };
  }

  private async runWithPolicy(
    hook: AnyDefinedHook,
    ref: string,
    payload: Record<string, unknown>,
    ctx: Awaited<ReturnType<DotAgentsRuntimeContextFactory['build']>>,
  ): Promise<{ value?: unknown; error?: string; attempts: number }> {
    const policy = hook.onFailure;
    const maxAttempts = typeof policy === 'object' && policy.kind === 'retry' ? Math.max(1, Math.min(policy.maxAttempts, 10)) : 1;
    const delayMs = typeof policy === 'object' && policy.kind === 'retry' ? Math.max(0, policy.delayMs ?? 0) : 0;

    let lastError: string | undefined;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const attemptController = new AbortController();
      const parentSignal = ctx.signal;
      const forwardAbort = () => attemptController.abort(parentSignal?.reason);
      if (parentSignal?.aborted) {
        attemptController.abort(parentSignal.reason);
      } else {
        parentSignal?.addEventListener('abort', forwardAbort, { once: true });
      }
      const attemptCtx = { ...ctx, signal: attemptController.signal };
      try {
        const value = await withTimeout(
          Promise.resolve(hook.run(payload as never, attemptCtx as never)),
          hook.timeoutMs,
          `Hook "${ref}" timed out after ${hook.timeoutMs}ms`,
          () => attemptController.abort(new Error(`Hook "${ref}" timed out after ${hook.timeoutMs}ms`)),
        );
        return { value, attempts: attempt };
      } catch (error) {
        lastError = error instanceof Error ? error.message : String(error);
        this.logger.warn({ ref, attempt, maxAttempts, error: lastError }, 'DotAgents TS hook attempt failed');
        if (attempt < maxAttempts && delayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, delayMs));
        }
      } finally {
        parentSignal?.removeEventListener('abort', forwardAbort);
      }
    }
    return { error: lastError ?? 'HOOK_UNKNOWN_ERROR', attempts: maxAttempts };
  }

  private async resolveAgentName(event: EmittableLifecycleEvent): Promise<string | null> {
    if (event.agentName?.trim()) return event.agentName.trim();
    if (event.actor?.name?.trim()) return event.actor.name.trim();
    if (!event.agentId || !this.dataSource) return null;
    const agent = await this.dataSource.getRepository(AgentEntity).findOne({
      where: { id: event.agentId as UUID },
      select: { id: true, name: true },
    });
    return agent?.name ?? null;
  }

  private async resolveProjectRoot(projectId: string | null): Promise<string | null> {
    if (!projectId || !this.dataSource) return null;
    const project = await this.dataSource.getRepository(ProjectEntity).findOneBy({ id: projectId as UUID });
    return project?.localFolderPath?.trim() || null;
  }

  private async resolveTurnDetails(conversationId: string | null, state: Record<string, unknown>): Promise<TurnDetailsSnapshot | null> {
    const fromState = readTurnDetailsFromState(state);
    if (fromState) return fromState;
    if (!conversationId || !this.dataSource || typeof this.dataSource.query !== 'function') return null;
    try {
      const rows = (await this.dataSource.query(
        'SELECT role, content, input, output FROM message_entity WHERE conversationId = ? ORDER BY createdAt DESC LIMIT 10',
        [conversationId],
      )) as Array<{ role?: string; content?: unknown; input?: string | null; output?: string | null }>;
      return extractTurnDetailsFromRows(rows);
    } catch {
      return null;
    }
  }
}

type TurnDetailsSnapshot = {
  userPrompt?: string;
  assistantText?: string;
  previousUserPrompt?: string;
  previousAssistantText?: string;
  toolEvents?: readonly { toolName: string; summary: string }[];
};

function readTurnDetailsFromState(state: Record<string, unknown>): TurnDetailsSnapshot | null {
  const details: TurnDetailsSnapshot = {};
  if (typeof state.userPrompt === 'string') details.userPrompt = state.userPrompt;
  if (typeof state.assistantText === 'string') details.assistantText = state.assistantText;
  if (typeof state.previousUserPrompt === 'string') details.previousUserPrompt = state.previousUserPrompt;
  if (typeof state.previousAssistantText === 'string') details.previousAssistantText = state.previousAssistantText;
  if (Array.isArray(state.toolEvents)) details.toolEvents = state.toolEvents as Array<{ toolName: string; summary: string }>;
  return Object.keys(details).length > 0 ? details : null;
}

function isInternalHookExecutionBypassed(): boolean {
  if (process.env.LILKA_INTERNAL === '1' || process.env.DOTAGENTS_INTERNAL === '1' || process.env.DOTAGENTS_EVAL_SANDBOX === '1') return true;
  const als = (globalThis as Record<symbol, { getStore?: () => unknown } | undefined>)[Symbol.for('lilka.hooks.dotagents.internalExecutionAls')];
  return als?.getStore?.() === true;
}

function buildTurnDetailsSnapshot(
  userPrompt: string | undefined,
  assistantText: string | undefined,
  previousUserPrompt?: string,
  previousAssistantText?: string,
): TurnDetailsSnapshot | null {
  const details: TurnDetailsSnapshot = {};
  if (userPrompt !== undefined) details.userPrompt = userPrompt;
  if (assistantText !== undefined) details.assistantText = assistantText;
  if (previousUserPrompt !== undefined) details.previousUserPrompt = previousUserPrompt;
  if (previousAssistantText !== undefined) details.previousAssistantText = previousAssistantText;
  return Object.keys(details).length > 0 ? details : null;
}

function extractTurnDetailsFromRows(
  rows: ReadonlyArray<{ role?: string; content?: unknown; input?: string | null; output?: string | null }>,
): TurnDetailsSnapshot | null {
  const userTexts: string[] = [];
  const assistantTexts: string[] = [];
  for (const row of rows) {
    const text = extractMessageRowText(row);
    if (!text) continue;
    if (row.role === 'assistant' && assistantTexts.length < 2) assistantTexts.push(text);
    if (row.role === 'user' && userTexts.length < 2) userTexts.push(text);
  }
  return buildTurnDetailsSnapshot(userTexts[0], assistantTexts[0], userTexts[1], assistantTexts[1]);
}

function extractPartText(item: unknown): string {
  if (!item || typeof item !== 'object') return '';
  const text = (item as Record<string, unknown>).text;
  return typeof text === 'string' ? text : '';
}

function extractTextFromJsonParts(trimmed: string): string | null {
  if (!trimmed.startsWith('[')) return null;
  try {
    const parsed = JSON.parse(trimmed) as unknown[];
    const parts = parsed.map(extractPartText).filter(Boolean);
    return parts.length > 0 ? parts.join('\n').trim() : null;
  } catch {
    return null;
  }
}

function extractMessageRowText(row: { content?: unknown; input?: string | null; output?: string | null }): string {
  if (typeof row.output === 'string' && row.output.trim()) return row.output.trim();
  if (typeof row.input === 'string' && row.input.trim()) return row.input.trim();
  if (typeof row.content !== 'string') return '';
  const trimmed = row.content.trim();
  if (!trimmed) return '';
  return extractTextFromJsonParts(trimmed) ?? trimmed;
}

function matchesFilter(hook: AnyDefinedHook, payload: Record<string, unknown>): boolean {
  const match = hook.match;
  if (!match) return true;
  if (match.trigger !== undefined) {
    const allowed = Array.isArray(match.trigger) ? match.trigger : [match.trigger];
    if (!allowed.includes(payload.trigger as never)) return false;
  }
  if (match.operationKind !== undefined) {
    const allowed = Array.isArray(match.operationKind) ? match.operationKind : [match.operationKind];
    if (!allowed.includes(payload.operationKind as string)) return false;
  }
  if (match.toolName !== undefined) {
    const allowed = Array.isArray(match.toolName) ? match.toolName : [match.toolName];
    if (!allowed.includes(payload.toolName as string)) return false;
  }
  return true;
}

function extractContextPayloadFields(contextState: Record<string, unknown>): Record<string, unknown> {
  return {
    prompt: typeof contextState.query === 'string' ? contextState.query : '',
    ...(typeof contextState.cwd === 'string' ? { cwd: contextState.cwd } : {}),
    ...(typeof contextState.tokenCount === 'number' ? { tokenCount: contextState.tokenCount } : {}),
    ...(typeof contextState.limitTokens === 'number' ? { limitTokens: contextState.limitTokens } : {}),
    ...(typeof contextState.contextWindow === 'number' ? { contextWindow: contextState.contextWindow } : {}),
    ...(typeof contextState.estimatedTokens === 'number' ? { estimatedTokens: contextState.estimatedTokens } : {}),
    ...(typeof contextState.utilizationRatio === 'number' ? { utilizationRatio: contextState.utilizationRatio } : {}),
    ...(typeof contextState.stepNumber === 'number' ? { stepNumber: contextState.stepNumber } : {}),
    ...(typeof contextState.isMidTurn === 'boolean' ? { isMidTurn: contextState.isMidTurn } : {}),
    ...(typeof contextState.currentGoal === 'string' ? { currentGoal: contextState.currentGoal } : {}),
    ...(typeof contextState.lastPrunedAtTokens === 'number' ? { lastPrunedAtTokens: contextState.lastPrunedAtTokens } : {}),
    ...(Array.isArray(contextState.items) ? { items: contextState.items } : {}),
  };
}

function extractToolPayloadFields(event: EmittableLifecycleEvent, state: Record<string, unknown>): Record<string, unknown> {
  return {
    ...(event.toolName ? { toolName: event.toolName } : {}),
    ...(state.toolInput && typeof state.toolInput === 'object' ? { toolInput: state.toolInput } : {}),
    ...(state.toolOutput !== undefined ? { toolOutput: unwrapToolOutputValue(state.toolOutput) } : {}),
    ...(event.toolStatus ? { toolStatus: event.toolStatus } : {}),
    ...(state.toolError && typeof state.toolError === 'object' ? { error: state.toolError } : {}),
  };
}

function extractTurnDetailsPayloadFields(turnDetails?: TurnDetailsSnapshot | null): Record<string, unknown> {
  if (!turnDetails) return {};
  return {
    ...(turnDetails.userPrompt !== undefined ? { userPrompt: turnDetails.userPrompt } : {}),
    ...(turnDetails.assistantText !== undefined ? { assistantText: turnDetails.assistantText } : {}),
    ...(turnDetails.previousUserPrompt !== undefined ? { previousUserPrompt: turnDetails.previousUserPrompt } : {}),
    ...(turnDetails.previousAssistantText !== undefined ? { previousAssistantText: turnDetails.previousAssistantText } : {}),
    ...(turnDetails.toolEvents !== undefined ? { toolEvents: turnDetails.toolEvents } : {}),
  };
}

function buildTypedPayload(
  eventName: DotAgentsHookEventName,
  event: EmittableLifecycleEvent,
  state: Record<string, unknown>,
  turnDetails?: TurnDetailsSnapshot | null,
): Record<string, unknown> {
  const contextState = (state.context && typeof state.context === 'object' ? state.context : {}) as Record<string, unknown>;
  return {
    event: eventName,
    operationId: event.operationId,
    runId: event.runId,
    trigger: event.trigger,
    operationKind: event.operationKind,
    conversationId: event.conversationId,
    taskId: event.taskId,
    userMessageCount: event.userMessageCount,
    toolErrorCount: event.toolErrorCount,
    ...(event.parentRunId ? { parentRunId: event.parentRunId } : {}),
    ...extractContextPayloadFields(contextState),
    ...extractToolPayloadFields(event, state),
    ...extractTurnDetailsPayloadFields(turnDetails),
  };
}

const MAX_INSPECTION_TEXT_CHARS = 8_000;

function boundInspectionString(value: string): string {
  return value.length > MAX_INSPECTION_TEXT_CHARS
    ? `${value.slice(0, MAX_INSPECTION_TEXT_CHARS)}\n… [truncated ${value.length - MAX_INSPECTION_TEXT_CHARS} chars]`
    : value;
}

function boundInspectionValue(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return boundInspectionString(value);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (depth >= 4) return '[nested]';
  if (Array.isArray(value)) return value.slice(0, 40).map((item) => boundInspectionValue(item, depth + 1));
  if (typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .slice(0, 40)
        .map(([k, v]) => [k, boundInspectionValue(v, depth + 1)]),
    );
  }
  return String(value);
}

export function snapshotStateForInspection(eventName: HookEventName, event: EmittableLifecycleEvent, state: Record<string, unknown>): Record<string, unknown> {
  const snapshot: Record<string, unknown> = { event: eventName };
  const ctx = state.context && typeof state.context === 'object' ? (state.context as Record<string, unknown>) : null;
  if (ctx) {
    if (typeof ctx.query === 'string') snapshot.prompt = boundInspectionString(ctx.query);
    if (ctx.sections && typeof ctx.sections === 'object') {
      const rawSections = ctx.sections as Record<string, unknown>;
      const sections: Record<string, string[]> = {};
      for (const [key, list] of Object.entries(rawSections)) {
        if (Array.isArray(list)) {
          sections[key] = list.filter((item): item is string => typeof item === 'string').map(boundInspectionString);
        }
      }
      snapshot.contextSections = sections;
    }
  }
  if (Array.isArray(state.dotAgentsAppendedContext) && state.dotAgentsAppendedContext.length > 0) {
    snapshot.appendedContext = (state.dotAgentsAppendedContext as Array<{ section: string; content: string }>).map((item) => ({
      section: item.section,
      content: boundInspectionString(item.content),
    }));
  }
  if (typeof state.replacedInstructions === 'string') snapshot.replacedInstructions = boundInspectionString(state.replacedInstructions);
  if (typeof state.replacedMessages === 'string') snapshot.replacedMessages = boundInspectionString(state.replacedMessages);
  if (event.toolName) snapshot.toolName = event.toolName;
  if (state.toolInput !== undefined) snapshot.toolInput = boundInspectionValue(state.toolInput);
  if (state.toolOutput !== undefined) snapshot.toolOutput = boundInspectionValue(state.toolOutput);
  if (state.toolBlocked !== undefined) snapshot.toolBlocked = boundInspectionValue(state.toolBlocked);
  if (state.metadata !== undefined) snapshot.metadata = boundInspectionValue(state.metadata);
  return snapshot;
}

function ensureContextSections(state: Record<string, unknown>): Record<string, string[]> | null {
  if (!state.context || typeof state.context !== 'object') return null;
  const ctx = state.context as Record<string, unknown>;
  if (!ctx.sections || typeof ctx.sections !== 'object') {
    ctx.sections = { instructions: [], memory: [], knowledge: [], files: [] };
  }
  return ctx.sections as Record<string, string[]>;
}

function applyHookResult(input: {
  eventName: HookEventName;
  hookRef: string;
  result: unknown;
  state: Record<string, unknown>;
  putContent?: (text: string) => string;
}): { effects: HookEffect[]; mutations: HookMutationTrace[]; blocked?: { reason: string; hookRef: string } } {
  if (!input.result || typeof input.result !== 'object' || Array.isArray(input.result)) {
    return { effects: [], mutations: [] };
  }
  const value = input.result as Record<string, unknown>;
  const effects: HookEffect[] = [];
  const mutations: HookMutationTrace[] = [];
  const storeContent = input.putContent ?? ((text: string) => text);

  const pushEffect = (effect: HookEffect) => {
    HookEffectForEventSchema.parse({ event: input.eventName, effect });
    effects.push(effect);
  };

  if (Array.isArray(value.appendContext)) {
    const appended = Array.isArray(input.state.dotAgentsAppendedContext)
      ? (input.state.dotAgentsAppendedContext as Array<{ section: string; content: string }>)
      : [];
    const sections = ensureContextSections(input.state);
    for (const item of value.appendContext) {
      if (!item || typeof item !== 'object') continue;
      const entry = item as { section?: string; content?: string };
      if (!entry.section || typeof entry.content !== 'string') continue;
      pushEffect({
        type: 'context.append',
        section: entry.section as 'instructions' | 'memory' | 'knowledge' | 'files',
        contentRef: (entry.content || 'empty').slice(0, 512),
      });
      appended.push({ section: entry.section, content: entry.content });
      if (sections) {
        const list = Array.isArray(sections[entry.section]) ? sections[entry.section] : [];
        sections[entry.section] = [...list, entry.content];
      }
      mutations.push({
        kind: 'context.append',
        section: entry.section,
        content: boundInspectionString(entry.content),
        charsAdded: entry.content.length,
      });
    }
    input.state.dotAgentsAppendedContext = appended;
  }

  if (typeof value.replaceInstructions === 'string') {
    const sections = ensureContextSections(input.state);
    const prevInstructions = sections?.instructions ? [...sections.instructions] : undefined;
    pushEffect({ type: 'context.replace', target: 'instructions', contentRef: (value.replaceInstructions || 'empty').slice(0, 512) });
    input.state.replacedInstructions = value.replaceInstructions;
    if (sections) {
      sections.instructions = [value.replaceInstructions];
    }
    mutations.push({
      kind: 'context.replace',
      target: 'instructions',
      before: prevInstructions ? boundInspectionValue(prevInstructions) : undefined,
      after: boundInspectionString(value.replaceInstructions),
      charsAdded: value.replaceInstructions.length,
    });
  }

  if (typeof value.replaceMessages === 'string') {
    const contentRef = storeContent(value.replaceMessages);
    pushEffect({ type: 'context.replace', target: 'messages', contentRef: contentRef || 'empty' });
    input.state.replacedMessages = value.replaceMessages;
    if (input.state.context && typeof input.state.context === 'object') {
      (input.state.context as Record<string, unknown>).messages = contentRef;
    }
    mutations.push({
      kind: 'context.replace',
      target: 'messages',
      after: boundInspectionString(value.replaceMessages),
      charsAdded: value.replaceMessages.length,
    });
  }

  if (value.block && typeof value.block === 'object' && typeof (value.block as { reason?: unknown }).reason === 'string') {
    const reason = (value.block as { reason: string }).reason;
    input.state.toolBlocked = { reason, hookRef: input.hookRef };
    mutations.push({ kind: 'block', reason });
    return { effects, mutations, blocked: { reason, hookRef: input.hookRef } };
  }

  if (value.patchInput && typeof value.patchInput === 'object' && !Array.isArray(value.patchInput)) {
    const patchObj = value.patchInput as Record<string, unknown>;
    const patch = Object.entries(patchObj).map(([key, val]) => ({
      op: 'replace' as const,
      path: `/${key}`,
      value: val as never,
    }));
    if (patch.length > 0) {
      pushEffect({ type: 'tool.input.patch', patch });
      const currentInput = (input.state.toolInput && typeof input.state.toolInput === 'object' ? input.state.toolInput : {}) as Record<string, unknown>;
      const nextInput = { ...currentInput, ...patchObj };
      input.state.toolInput = nextInput;
      mutations.push({
        kind: 'tool.input.patch',
        patchedKeys: Object.keys(patchObj),
        before: boundInspectionValue(currentInput),
        after: boundInspectionValue(nextInput),
      });
    }
  }

  if (value.patchOutput !== undefined) {
    const prevOutput = input.state.toolOutput;
    pushEffect({
      type: 'tool.output.patch',
      patch: [{ op: 'replace', path: '/output', value: value.patchOutput as never }],
    });
    input.state.toolOutput = wrapToolOutputLike(prevOutput, value.patchOutput);
    mutations.push({
      kind: 'tool.output.patch',
      before: boundInspectionValue(unwrapToolOutputValue(prevOutput)),
      after: boundInspectionValue(value.patchOutput),
    });
  }

  if (value.fallbackOutput !== undefined) {
    const prevOutput = input.state.toolOutput;
    pushEffect({
      type: 'tool.output.patch',
      patch: [{ op: 'replace', path: '/output', value: value.fallbackOutput as never }],
    });
    input.state.toolOutput = wrapToolOutputLike(prevOutput, value.fallbackOutput);
    input.state.toolRecovered = true;
    mutations.push({
      kind: 'tool.output.patch',
      recovered: true,
      before: boundInspectionValue(unwrapToolOutputValue(prevOutput)),
      after: boundInspectionValue(value.fallbackOutput),
    });
  }

  if (Array.isArray(value.operations) && value.operations.length > 0) {
    const existing = Array.isArray(input.state.pruneOperations) ? (input.state.pruneOperations as unknown[]) : [];
    const nextOperations = [...existing, ...value.operations];
    input.state.pruneOperations = nextOperations;
    if (value.metadata && typeof value.metadata === 'object' && !Array.isArray(value.metadata)) {
      input.state.pruneMetadata = {
        ...((input.state.pruneMetadata && typeof input.state.pruneMetadata === 'object'
          ? (input.state.pruneMetadata as Record<string, unknown>)
          : {}) as Record<string, unknown>),
        ...(value.metadata as Record<string, unknown>),
      };
    }
    const summaryRef = `prune:${value.operations.length}`;
    pushEffect({ type: 'context.replace', target: 'messages', contentRef: summaryRef });
    mutations.push({
      kind: 'context.replace',
      target: 'messages',
      after: boundInspectionValue(value.metadata ?? { operations: value.operations.length }),
    });
  }

  if (value.patchMetadata && typeof value.patchMetadata === 'object' && !Array.isArray(value.patchMetadata)) {
    const patchObj = value.patchMetadata as Record<string, unknown>;
    const patch = Object.entries(patchObj).map(([key, val]) => ({
      op: 'replace' as const,
      path: `/${key}`,
      value: val as never,
    }));
    if (patch.length > 0) {
      pushEffect({ type: 'run.metadata.patch', patch });
      const currentMeta = (input.state.metadata && typeof input.state.metadata === 'object' ? input.state.metadata : {}) as Record<string, unknown>;
      const nextMeta = { ...currentMeta, ...patchObj };
      input.state.metadata = nextMeta;
      mutations.push({
        kind: 'metadata.patch',
        patchedKeys: Object.keys(patchObj),
        before: boundInspectionValue(currentMeta),
        after: boundInspectionValue(nextMeta),
      });
    }
  }

  if (value.dispatchReaction && typeof value.dispatchReaction === 'object') {
    const dispatchId =
      typeof (value.dispatchReaction as { dispatchId?: unknown }).dispatchId === 'string'
        ? (value.dispatchReaction as { dispatchId: string }).dispatchId
        : randomUUID();
    pushEffect({ type: 'reaction.dispatch', dispatchId });
    mutations.push({ kind: 'reaction.dispatch', target: dispatchId });
  }

  return { effects, mutations };
}

function isWrappedToolOutput(value: unknown): value is { output: unknown } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const keys = Object.keys(value);
  return keys.length === 1 && keys[0] === 'output';
}

function unwrapToolOutputValue(value: unknown): unknown {
  return isWrappedToolOutput(value) ? value.output : value;
}

function wrapToolOutputLike(previous: unknown, nextValue: unknown): unknown {
  if (isWrappedToolOutput(previous)) {
    return { output: nextValue };
  }
  return nextValue;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string, onTimeout?: () => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => {
        onTimeout?.();
        reject(new Error(message));
      },
      Math.max(100, timeoutMs),
    );
    promise
      .then((value) => {
        clearTimeout(timer);
        resolve(value);
      })
      .catch((error) => {
        clearTimeout(timer);
        reject(error);
      });
  });
}
