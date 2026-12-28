import type { DotAgentsContext, DotAgentsModelsConfig } from './context.types';
import type { DotAgentsHostCapabilityName, PickHostCapabilities } from './host-capabilities.types';

// biome-ignore-start lint/style/useNamingConvention: Hook event names use the canonical DotAgents snake_case catalog.

export const DOTAGENTS_HOOK_BRAND = 'dotagents.hook.v1' as const;
export const DOTAGENTS_HOOK_PACK_BRAND = 'dotagents.hook-pack.v1' as const;

export const DOTAGENTS_HOOK_EVENTS = [
  'session_start',
  'session_end',
  'session_reset',
  'run_cancel',
  'subagent_start',
  'subagent_stop',
  'user_message_before',
  'user_message_after',
  'agent_message_before',
  'agent_message_after',
  'turn_interrupt',
  'context_limit_reached',
  'context_history_prune',
  'context_compression_before',
  'context_compression_after',
  'tool_calling_before',
  'tool_calling_after',
  'tool_calling_error',
] as const;

export type DotAgentsHookEventName = (typeof DOTAGENTS_HOOK_EVENTS)[number];

export type DotAgentsHookTriggerKind = 'conversation' | 'child' | 'manual' | 'schedule' | 'event' | 'goal';

export interface DotAgentsBaseHookEvent<TEvent extends DotAgentsHookEventName> {
  readonly event: TEvent;
  readonly operationId: string;
  readonly runId?: string;
  readonly trigger?: DotAgentsHookTriggerKind;
  readonly operationKind?: string;
  readonly conversationId?: string;
  readonly taskId?: string;
  readonly userMessageCount?: number;
  readonly toolErrorCount?: number;
}

export interface DotAgentsContextAppendEffect {
  readonly section: 'instructions' | 'memory' | 'knowledge' | 'files';
  readonly content: string;
}

export interface DotAgentsContextHookReturn {
  readonly appendContext?: readonly DotAgentsContextAppendEffect[];
  readonly replaceInstructions?: string;
  readonly replaceMessages?: string;
}

export interface DotAgentsMetadataHookReturn {
  readonly patchMetadata?: Record<string, unknown>;
}

export interface DotAgentsReactionDispatch {
  readonly dispatchId?: string;
  readonly kind?: string;
  readonly payload?: Record<string, unknown>;
}

export interface DotAgentsHistoryPruneCandidate {
  readonly messageIndex: number;
  readonly partIndex: number;
  readonly kind: 'reasoning' | 'tool-result' | 'tool-call-input';
  readonly toolCallId?: string;
  readonly toolName?: string;
  readonly charLength: number;
  readonly estimatedTokens: number;
  readonly ageTurns: number;
  readonly isError?: boolean;
  readonly filePathHint?: string;
  readonly preview: string;
}

export type DotAgentsHistoryPruneOperation =
  | { readonly op: 'drop_reasoning'; readonly messageIndex: number; readonly partIndex: number }
  | { readonly op: 'mask_tool_result'; readonly toolCallId: string; readonly replacement: string }
  | { readonly op: 'compact_tool_input'; readonly toolCallId: string; readonly replacementInput: Record<string, unknown> };

export interface DotAgentsHistoryPruneMetadata {
  readonly tokensSaved?: number;
  readonly maskedCount?: number;
  readonly droppedReasoningCount?: number;
  readonly compactedInputCount?: number;
  readonly strategy?: 'deterministic' | 's1' | 'mixed';
}

export interface DotAgentsHistoryPruneResult {
  readonly operations?: readonly DotAgentsHistoryPruneOperation[];
  readonly metadata?: DotAgentsHistoryPruneMetadata;
}

export interface DotAgentsHookEventMap {
  session_start: {
    payload: DotAgentsBaseHookEvent<'session_start'> & {
      readonly cwd?: string;
    };
    result: (DotAgentsContextHookReturn & DotAgentsMetadataHookReturn) | void;
  };
  session_end: {
    payload: DotAgentsBaseHookEvent<'session_end'> & {
      readonly userPrompt?: string;
      readonly assistantText?: string;
      readonly previousUserPrompt?: string;
      readonly previousAssistantText?: string;
      readonly toolEvents?: readonly { readonly toolName: string; readonly summary: string }[];
    };
    result: (DotAgentsMetadataHookReturn & { readonly dispatchReaction?: DotAgentsReactionDispatch }) | void;
  };
  session_reset: {
    payload: DotAgentsBaseHookEvent<'session_reset'> & {
      readonly reason?: string;
    };
    result: void;
  };
  run_cancel: {
    payload: DotAgentsBaseHookEvent<'run_cancel'>;
    result: void;
  };
  subagent_start: {
    payload: DotAgentsBaseHookEvent<'subagent_start'> & { readonly parentRunId?: string };
    result: void;
  };
  subagent_stop: {
    payload: DotAgentsBaseHookEvent<'subagent_stop'> & { readonly parentRunId?: string };
    result: void;
  };
  user_message_before: {
    payload: DotAgentsBaseHookEvent<'user_message_before'> & {
      readonly prompt: string;
      readonly cwd?: string;
    };
    result: DotAgentsContextHookReturn | void;
  };
  user_message_after: {
    payload: DotAgentsBaseHookEvent<'user_message_after'> & {
      readonly prompt: string;
      readonly cwd?: string;
    };
    result: DotAgentsContextHookReturn | void;
  };
  agent_message_before: {
    payload: DotAgentsBaseHookEvent<'agent_message_before'>;
    result: void;
  };
  agent_message_after: {
    payload: DotAgentsBaseHookEvent<'agent_message_after'> & {
      readonly userPrompt?: string;
      readonly assistantText?: string;
      readonly previousUserPrompt?: string;
      readonly previousAssistantText?: string;
      readonly toolEvents?: readonly { readonly toolName: string; readonly summary: string }[];
    };
    result: { readonly dispatchReaction?: DotAgentsReactionDispatch } | void;
  };
  turn_interrupt: {
    payload: DotAgentsBaseHookEvent<'turn_interrupt'>;
    result: void;
  };
  context_limit_reached: {
    payload: DotAgentsBaseHookEvent<'context_limit_reached'> & {
      readonly tokenCount: number;
      readonly limitTokens?: number;
      readonly contextWindow?: number;
    };
    result: DotAgentsContextHookReturn | void;
  };
  context_history_prune: {
    payload: DotAgentsBaseHookEvent<'context_history_prune'> & {
      readonly estimatedTokens: number;
      readonly contextWindow: number;
      readonly utilizationRatio: number;
      readonly stepNumber: number;
      readonly isMidTurn: boolean;
      readonly currentGoal: string;
      readonly lastPrunedAtTokens?: number;
      readonly items: readonly DotAgentsHistoryPruneCandidate[];
    };
    result: DotAgentsHistoryPruneResult | void;
  };
  context_compression_before: {
    payload: DotAgentsBaseHookEvent<'context_compression_before'> & {
      readonly tokenCount: number;
      readonly limitTokens?: number;
      readonly contextWindow?: number;
    };
    result: DotAgentsContextHookReturn | void;
  };
  context_compression_after: {
    payload: DotAgentsBaseHookEvent<'context_compression_after'> & {
      readonly tokenCount: number;
      readonly limitTokens?: number;
      readonly contextWindow?: number;
    };
    result: DotAgentsContextHookReturn | void;
  };
  tool_calling_before: {
    payload: DotAgentsBaseHookEvent<'tool_calling_before'> & {
      readonly toolName: string;
      readonly toolInput: Record<string, unknown>;
      readonly toolCallId?: string;
    };
    result: {
      readonly appendContext?: readonly DotAgentsContextAppendEffect[];
      readonly patchInput?: Record<string, unknown>;
      readonly block?: { readonly reason: string };
    } | void;
  };
  tool_calling_after: {
    payload: DotAgentsBaseHookEvent<'tool_calling_after'> & {
      readonly toolName: string;
      readonly toolInput: Record<string, unknown>;
      readonly toolOutput: unknown;
      readonly toolStatus: 'success' | 'error';
      readonly toolCallId?: string;
    };
    result: {
      readonly patchOutput?: unknown;
    } | void;
  };
  tool_calling_error: {
    payload: DotAgentsBaseHookEvent<'tool_calling_error'> & {
      readonly toolName: string;
      readonly toolInput: Record<string, unknown>;
      readonly toolOutput?: unknown;
      readonly error?: { readonly code?: string; readonly message: string };
      readonly toolCallId?: string;
    };
    result: {
      readonly fallbackOutput?: unknown;
    } | void;
  };
}

export type DotAgentsHookPayload<TEvent extends DotAgentsHookEventName> = DotAgentsHookEventMap[TEvent]['payload'];
export type DotAgentsHookResult<TEvent extends DotAgentsHookEventName> = DotAgentsHookEventMap[TEvent]['result'];

export type DotAgentsHookFailurePolicy = 'continue' | 'stop' | { readonly kind: 'retry'; readonly maxAttempts: number; readonly delayMs?: number };

export interface DotAgentsHookMatch<TEvent extends DotAgentsHookEventName> {
  readonly trigger?: DotAgentsHookTriggerKind | readonly DotAgentsHookTriggerKind[];
  readonly operationKind?: string | readonly string[];
  readonly toolName?: TEvent extends 'tool_calling_before' | 'tool_calling_after' | 'tool_calling_error' ? string | readonly string[] : never;
}

export type DotAgentsHookModelsConfig = DotAgentsModelsConfig;

export interface DotAgentsHookSpec<TEvent extends DotAgentsHookEventName, TCaps extends readonly DotAgentsHostCapabilityName[] = readonly []> {
  readonly name: string;
  readonly description?: string;
  readonly event: TEvent;
  readonly version?: string;
  readonly tags?: readonly string[];
  readonly enabled?: boolean;
  readonly order?: number;
  readonly parallel?: boolean;
  readonly async?: boolean;
  readonly timeoutMs?: number;
  readonly onFailure?: DotAgentsHookFailurePolicy;
  readonly match?: DotAgentsHookMatch<TEvent>;
  readonly capabilities?: TCaps;
  readonly models?: DotAgentsHookModelsConfig;
  run(
    event: DotAgentsHookPayload<TEvent>,
    ctx: DotAgentsContext<PickHostCapabilities<TCaps>>,
  ): Promise<DotAgentsHookResult<TEvent>> | DotAgentsHookResult<TEvent>;
}

export interface DotAgentsHookExtendOverrides<TEvent extends DotAgentsHookEventName, TCaps extends readonly DotAgentsHostCapabilityName[]> {
  readonly name?: string;
  readonly description?: string;
  readonly version?: string;
  readonly tags?: readonly string[];
  readonly enabled?: boolean;
  readonly order?: number;
  readonly parallel?: boolean;
  readonly async?: boolean;
  readonly timeoutMs?: number;
  readonly onFailure?: DotAgentsHookFailurePolicy;
  readonly match?: DotAgentsHookMatch<TEvent>;
  readonly capabilities?: TCaps;
  readonly models?: DotAgentsHookModelsConfig;
  run?: (
    event: DotAgentsHookPayload<TEvent>,
    ctx: DotAgentsContext<PickHostCapabilities<TCaps>>,
    next: (
      event: DotAgentsHookPayload<TEvent>,
      ctx: DotAgentsContext<PickHostCapabilities<TCaps>>,
    ) => Promise<DotAgentsHookResult<TEvent>> | DotAgentsHookResult<TEvent>,
  ) => Promise<DotAgentsHookResult<TEvent>> | DotAgentsHookResult<TEvent>;
}

export interface DefinedHook<
  TEvent extends DotAgentsHookEventName = DotAgentsHookEventName,
  TCaps extends readonly DotAgentsHostCapabilityName[] = readonly DotAgentsHostCapabilityName[],
> {
  readonly $$type: typeof DOTAGENTS_HOOK_BRAND;
  readonly name: string;
  readonly description: string;
  readonly event: TEvent;
  readonly version: string;
  readonly tags: readonly string[];
  readonly enabled: boolean;
  readonly order: number;
  readonly parallel: boolean;
  readonly async: boolean;
  readonly timeoutMs: number;
  readonly onFailure: DotAgentsHookFailurePolicy;
  readonly match?: DotAgentsHookMatch<TEvent>;
  readonly capabilities: TCaps;
  readonly models?: DotAgentsHookModelsConfig;
  readonly run: (
    event: DotAgentsHookPayload<TEvent>,
    ctx: DotAgentsContext<PickHostCapabilities<TCaps>>,
  ) => Promise<DotAgentsHookResult<TEvent>> | DotAgentsHookResult<TEvent>;
  extend<TNextCaps extends readonly DotAgentsHostCapabilityName[] = TCaps>(
    overrides: DotAgentsHookExtendOverrides<TEvent, TNextCaps>,
  ): DefinedHook<TEvent, TNextCaps>;
}

// biome-ignore lint/suspicious/noExplicitAny: Heterogeneous hook collections require bivariant erased generics.
export type AnyDefinedHook = DefinedHook<any, any>;

export interface DotAgentsComposeHooksSpec<TEvent extends DotAgentsHookEventName> {
  readonly name: string;
  readonly description?: string;
  readonly event: TEvent;
  readonly version?: string;
  readonly tags?: readonly string[];
  readonly enabled?: boolean;
  readonly timeoutMs?: number;
  readonly onFailure?: DotAgentsHookFailurePolicy;
  readonly match?: DotAgentsHookMatch<TEvent>;
  // biome-ignore lint/suspicious/noExplicitAny: Composed hooks may declare distinct capability subsets.
  readonly hooks: readonly DefinedHook<TEvent, any>[];
}

function resolveHookMetadataDefaults<TEvent extends DotAgentsHookEventName, TCaps extends readonly DotAgentsHostCapabilityName[]>(
  spec: DotAgentsHookSpec<TEvent, TCaps>,
) {
  return {
    description: spec.description ?? '',
    version: spec.version ?? '1.0.0',
    tags: [...(spec.tags ?? [])],
    ...(spec.models ? { models: { ...spec.models } } : {}),
  };
}

function resolveHookExecutionDefaults<TEvent extends DotAgentsHookEventName, TCaps extends readonly DotAgentsHostCapabilityName[]>(
  spec: DotAgentsHookSpec<TEvent, TCaps>,
) {
  return {
    enabled: spec.enabled ?? true,
    order: spec.order ?? 0,
    parallel: spec.parallel ?? false,
    async: spec.async ?? false,
    timeoutMs: spec.timeoutMs ?? 30_000,
    onFailure: spec.onFailure ?? 'continue',
  };
}

function buildDefinedHook<TEvent extends DotAgentsHookEventName, TCaps extends readonly DotAgentsHostCapabilityName[]>(
  spec: DotAgentsHookSpec<TEvent, TCaps>,
): DefinedHook<TEvent, TCaps> {
  const name = spec.name.trim();
  if (!name) throw new Error('DotAgents hook requires a non-empty name');
  if (!DOTAGENTS_HOOK_EVENTS.includes(spec.event)) {
    throw new Error(`Unsupported DotAgents hook event: ${String(spec.event)}`);
  }
  const capabilities = (spec.capabilities ?? ([] as unknown as TCaps)) as TCaps;
  const hook: DefinedHook<TEvent, TCaps> = {
    $$type: DOTAGENTS_HOOK_BRAND,
    name,
    event: spec.event,
    match: spec.match,
    capabilities,
    ...resolveHookMetadataDefaults(spec),
    ...resolveHookExecutionDefaults(spec),
    run: spec.run,
    extend<TNextCaps extends readonly DotAgentsHostCapabilityName[] = TCaps>(
      overrides: DotAgentsHookExtendOverrides<TEvent, TNextCaps>,
    ): DefinedHook<TEvent, TNextCaps> {
      const nextCaps = (overrides.capabilities ?? (capabilities as unknown as TNextCaps)) as TNextCaps;
      const baseRun = hook.run as unknown as (
        event: DotAgentsHookPayload<TEvent>,
        ctx: DotAgentsContext<PickHostCapabilities<TNextCaps>>,
      ) => Promise<DotAgentsHookResult<TEvent>> | DotAgentsHookResult<TEvent>;
      const overrideRun = overrides.run;
      return buildDefinedHook<TEvent, TNextCaps>({
        name: overrides.name ?? hook.name,
        description: overrides.description ?? hook.description,
        event: hook.event,
        version: overrides.version ?? hook.version,
        tags: overrides.tags ?? hook.tags,
        enabled: overrides.enabled ?? hook.enabled,
        order: overrides.order ?? hook.order,
        parallel: overrides.parallel ?? hook.parallel,
        async: overrides.async ?? hook.async,
        timeoutMs: overrides.timeoutMs ?? hook.timeoutMs,
        onFailure: overrides.onFailure ?? hook.onFailure,
        match: overrides.match ?? hook.match,
        capabilities: nextCaps,
        models: overrides.models ?? hook.models,
        run: overrideRun ? (event, ctx) => overrideRun(event, ctx, baseRun) : baseRun,
      });
    },
  };
  return Object.freeze(hook);
}

/**
 * Defines a strongly-typed, event-scoped DotAgents hook.
 */
export function defineHook<const TEvent extends DotAgentsHookEventName, const TCaps extends readonly DotAgentsHostCapabilityName[] = readonly []>(
  spec: DotAgentsHookSpec<TEvent, TCaps>,
): DefinedHook<TEvent, TCaps> {
  return buildDefinedHook(spec);
}

function matchesFilter(match: DotAgentsHookMatch<DotAgentsHookEventName> | undefined, event: DotAgentsHookPayload<DotAgentsHookEventName>): boolean {
  if (!match) return true;
  if (match.trigger) {
    const allowed = Array.isArray(match.trigger) ? match.trigger : [match.trigger];
    if (!event.trigger || !allowed.includes(event.trigger)) return false;
  }
  if (match.operationKind) {
    const allowed = Array.isArray(match.operationKind) ? match.operationKind : [match.operationKind];
    if (!event.operationKind || !allowed.includes(event.operationKind)) return false;
  }
  if (match.toolName && 'toolName' in event) {
    const allowed = Array.isArray(match.toolName) ? match.toolName : [match.toolName];
    if (!allowed.includes(event.toolName)) return false;
  }
  return true;
}

/**
 * Composes multiple hooks for the SAME lifecycle event into a single typed hook
 * so an agent can select one hook file from `.agents/hooks/<event>/`.
 */
export function composeHooks<const TEvent extends DotAgentsHookEventName>(
  spec: DotAgentsComposeHooksSpec<TEvent>,
): DefinedHook<TEvent, readonly DotAgentsHostCapabilityName[]> {
  for (const child of spec.hooks) {
    if (child.event !== spec.event) {
      throw new Error(`Cannot compose hook "${child.name}" (event "${child.event}") into event "${spec.event}"`);
    }
  }
  const mergedCaps = [...new Set(spec.hooks.flatMap((child) => child.capabilities))] as readonly DotAgentsHostCapabilityName[];
  const ordered = [...spec.hooks].sort((left, right) => left.order - right.order);

  return buildDefinedHook<TEvent, readonly DotAgentsHostCapabilityName[]>({
    name: spec.name,
    description: spec.description,
    event: spec.event,
    version: spec.version,
    tags: spec.tags,
    enabled: spec.enabled,
    timeoutMs: spec.timeoutMs ?? Math.max(30_000, ...ordered.map((child) => child.timeoutMs)),
    onFailure: spec.onFailure,
    match: spec.match,
    capabilities: mergedCaps,
    async run(event, ctx) {
      let currentEvent = event;
      const merged: Record<string, unknown> = {};
      const appended: DotAgentsContextAppendEffect[] = [];

      for (const child of ordered) {
        if (!child.enabled) continue;
        if (!matchesFilter(child.match, currentEvent as DotAgentsHookPayload<DotAgentsHookEventName>)) continue;
        const result = (await child.run(currentEvent, ctx as never)) as Record<string, unknown> | undefined | void;
        if (!result || typeof result !== 'object') continue;

        if ('block' in result && result.block) {
          return { ...merged, block: result.block } as unknown as DotAgentsHookResult<TEvent>;
        }
        if ('appendContext' in result && Array.isArray(result.appendContext)) {
          appended.push(...(result.appendContext as DotAgentsContextAppendEffect[]));
        }
        if ('patchInput' in result && result.patchInput && typeof result.patchInput === 'object') {
          const prevPatch = (merged.patchInput as Record<string, unknown> | undefined) ?? {};
          merged.patchInput = { ...prevPatch, ...(result.patchInput as Record<string, unknown>) };
          if ('toolInput' in currentEvent && currentEvent.toolInput && typeof currentEvent.toolInput === 'object') {
            currentEvent = {
              ...currentEvent,
              toolInput: { ...(currentEvent.toolInput as Record<string, unknown>), ...(result.patchInput as Record<string, unknown>) },
            };
          }
        }
        if ('patchMetadata' in result && result.patchMetadata && typeof result.patchMetadata === 'object') {
          const prevMeta = (merged.patchMetadata as Record<string, unknown> | undefined) ?? {};
          merged.patchMetadata = { ...prevMeta, ...(result.patchMetadata as Record<string, unknown>) };
        }
        for (const [key, value] of Object.entries(result)) {
          if (key === 'appendContext' || key === 'patchInput' || key === 'patchMetadata') continue;
          merged[key] = value;
        }
      }

      if (appended.length > 0) merged.appendContext = appended;
      return (Object.keys(merged).length > 0 ? merged : undefined) as DotAgentsHookResult<TEvent>;
    },
  });
}

export interface DotAgentsHookPackSpec {
  readonly name: string;
  readonly description?: string;
  readonly version?: string;
  readonly tags?: readonly string[];
  readonly enabled?: boolean;
  readonly models?: DotAgentsHookModelsConfig;
  readonly hooks: readonly AnyDefinedHook[];
}

export interface DefinedHookPack {
  readonly $$type: typeof DOTAGENTS_HOOK_PACK_BRAND;
  readonly name: string;
  readonly description: string;
  readonly version: string;
  readonly tags: readonly string[];
  readonly enabled: boolean;
  readonly models?: DotAgentsHookModelsConfig;
  readonly hooks: readonly AnyDefinedHook[];
}

/**
 * Defines a cohesive pack of DotAgents hooks (typically exported from `{pack}/index.ts`)
 * that an agent can select via `hook_pack` in `AGENT.md`.
 */
export function defineHookPack(spec: DotAgentsHookPackSpec): DefinedHookPack {
  const name = spec.name.trim();
  if (!name) throw new Error('DotAgents hook pack requires a non-empty name');
  return Object.freeze({
    $$type: DOTAGENTS_HOOK_PACK_BRAND,
    name,
    description: spec.description ?? '',
    version: spec.version ?? '1.0.0',
    tags: [...(spec.tags ?? [])],
    enabled: spec.enabled ?? true,
    ...(spec.models ? { models: { ...spec.models } } : {}),
    hooks: [...spec.hooks],
  });
}

export function isDefinedHook(value: unknown): value is AnyDefinedHook {
  return Boolean(value && typeof value === 'object' && (value as { $$type?: unknown }).$$type === DOTAGENTS_HOOK_BRAND);
}

export function isDefinedHookPack(value: unknown): value is DefinedHookPack {
  return Boolean(value && typeof value === 'object' && (value as { $$type?: unknown }).$$type === DOTAGENTS_HOOK_PACK_BRAND);
}

// biome-ignore-end lint/style/useNamingConvention: Hook event names use the canonical DotAgents snake_case catalog.
