import type { HookEventName } from '@/server/shared/hooks';
import type { HookActionKind } from './HookActionEditor';

/**
 * Describes, for the UI, what an action does at runtime and where its result goes.
 *
 * Source of truth (server side):
 * - `EFFECTS_BY_EVENT` in `src/server/shared/hooks/hook-contracts.ts` defines which effect
 *   types are even allowed for a given `HookEventName`.
 * - `HookLifecycleActionExecutor` in
 *   `src/server/lilka/messages/outbound/adapters/hook-lifecycle-action.executor.ts` decides
 *   whether an action actually emits an effect, or runs for its side effects only, or is a
 *   silent no-op for the current event.
 *
 * Keeping this table aligned with those two files is what lets the editor tell the truth about
 * "para onde vai o resultado" instead of leaving the user guessing.
 */

export type EffectOutcome =
  /** The action produces an effect that changes the run (context/tool/metadata). */
  | 'effect'
  /** The action runs for its side effect only; nothing flows back into the run. */
  | 'sideEffect'
  /** The action executes but its result is discarded for this event (inert). */
  | 'discarded'
  /** The action never fires for this event; it is fully inert here. */
  | 'inert';

export interface HookEffectGuide {
  outcome: EffectOutcome;
  /** i18n key describing the effect / destination. */
  descriptionKey: string;
  /** Optional i18n key with a precondition the action needs to actually do something. */
  requirementKey?: string;
}

/**
 * Effect types allowed per event, mirrored from `EFFECTS_BY_EVENT`. Used to detect events where
 * no effect can be applied at all, regardless of the action kind.
 */
const EFFECTS_BY_EVENT: Partial<Record<HookEventName, ReadonlySet<string>>> = {
  // biome-ignore-start lint/style/useNamingConvention: HookEventName catalog uses snake_case event names
  user_message_before: new Set(['context.append', 'context.replace']),
  user_message_after: new Set(['context.append', 'context.replace']),
  context_limit_reached: new Set(['context.append', 'context.replace']),
  context_history_prune: new Set(['context.replace', 'run.metadata.patch']),
  context_compression_before: new Set(['context.append', 'context.replace']),
  context_compression_after: new Set(['context.append', 'context.replace']),
  tool_calling_before: new Set(['tool.input.patch']),
  tool_calling_after: new Set(['tool.output.patch']),
  tool_calling_error: new Set(['tool.output.patch']),
  session_start: new Set(['run.metadata.patch']),
  session_end: new Set(['run.metadata.patch', 'reaction.dispatch']),
  agent_message_after: new Set(['reaction.dispatch']),
  // biome-ignore-end lint/style/useNamingConvention: HookEventName catalog uses snake_case event names
};

/** Events where an agent/agency/script can inject context (context.append/replace allowed). */
const CONTEXT_EFFECT_EVENTS: ReadonlySet<HookEventName> = new Set(['user_message_before', 'context_compression_before']);

export function eventAcceptsEffects(event: HookEventName): boolean {
  return (EFFECTS_BY_EVENT[event]?.size ?? 0) > 0;
}

/**
 * Resolves what a given action kind does at a given event. Returns the outcome plus i18n keys the
 * editor renders in the "Resultado desta ação" block.
 */
export function resolveHookEffectGuide(kind: HookActionKind, event: HookEventName): HookEffectGuide {
  if ((kind === 'agent' || kind === 'agency') && (event === 'tool_calling_after' || event === 'tool_calling_error')) {
    return { outcome: 'effect', descriptionKey: 'hooks.effect.transform.toolOutput', requirementKey: 'hooks.effect.agent.contextRequirement' };
  }
  if ((kind === 'agent' || kind === 'agency' || kind === 'script') && event === 'context_compression_before') {
    return { outcome: 'effect', descriptionKey: 'hooks.effect.transform.context', requirementKey: 'hooks.effect.agent.contextRequirement' };
  }
  if (kind === 'agent') {
    // executor.contextOutput: only context-injection events yield a context effect.
    if (CONTEXT_EFFECT_EVENTS.has(event))
      return {
        outcome: 'effect',
        descriptionKey: 'hooks.effect.agent.context',
        requirementKey: 'hooks.effect.agent.contextRequirement',
      };
    return { outcome: 'discarded', descriptionKey: 'hooks.effect.agent.discarded' };
  }

  if (kind === 'agency') {
    // executor.executeAgency: with awaitResult it injects the agency summary in context events;
    // elsewhere it runs the agency task for its side effect.
    if (CONTEXT_EFFECT_EVENTS.has(event))
      return {
        outcome: 'effect',
        descriptionKey: 'hooks.effect.agency.context',
        requirementKey: 'hooks.effect.agency.contextRequirement',
      };
    return { outcome: 'sideEffect', descriptionKey: 'hooks.effect.agency.side' };
  }

  if (kind === 'script') {
    // executor.executeScript → contextOutput: same rule as agent.
    if (CONTEXT_EFFECT_EVENTS.has(event))
      return {
        outcome: 'effect',
        descriptionKey: 'hooks.effect.script.context',
        requirementKey: 'hooks.effect.agent.contextRequirement',
      };
    return { outcome: 'discarded', descriptionKey: 'hooks.effect.script.discarded' };
  }

  if (kind === 'retrieval') {
    // executor.executeRetrieval always emits context.append, but only context events accept it.
    if (CONTEXT_EFFECT_EVENTS.has(event)) return { outcome: 'effect', descriptionKey: 'hooks.effect.retrieval.context' };
    return { outcome: 'discarded', descriptionKey: 'hooks.effect.retrieval.discarded' };
  }

  if (kind === 'transform') {
    // executor.executeTransform: effect depends on the transform id and a strict event match.
    if (event === 'context_compression_before')
      return {
        outcome: 'effect',
        descriptionKey: 'hooks.effect.transform.context',
        requirementKey: 'hooks.effect.transform.compressionRequirement',
      };
    if (event === 'agent_message_after')
      return {
        outcome: 'effect',
        descriptionKey: 'hooks.effect.transform.reaction',
        requirementKey: 'hooks.effect.transform.memoryRequirement',
      };
    return { outcome: 'inert', descriptionKey: 'hooks.effect.transform.inert' };
  }

  // command / tool / mcp are fire-and-forget: they run but never patch the run flow.
  if (kind === 'command') return { outcome: 'sideEffect', descriptionKey: 'hooks.effect.command.side' };
  if (kind === 'tool') {
    if (event === 'tool_calling_after') {
      return {
        outcome: 'effect',
        descriptionKey: 'hooks.effect.transform.toolOutput',
        requirementKey: 'hooks.effect.tool.rtkRequirement',
      };
    }
    return { outcome: 'sideEffect', descriptionKey: 'hooks.effect.tool.side' };
  }
  return { outcome: 'sideEffect', descriptionKey: 'hooks.effect.mcp.side' };
}

export function isInertOutcome(outcome: EffectOutcome): boolean {
  return outcome === 'discarded' || outcome === 'inert';
}
