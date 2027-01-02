import type { HookEventName } from '@/server/shared/hooks';
import type { HookActionKind } from './HookActionEditor';

/**
 * Flat, named event catalog. Replaces the previous generic `boundary × phase` (+operationKind)
 * matrix. Each entry pins one concrete `HookEventName` emitted by the runtime and exposes only the
 * creation choices that make sense there.
 *
 * Source of truth (backend):
 * - `HookEventNameSchema` / `EFFECTS_BY_EVENT` in `src/server/shared/hooks/hook-contracts.ts`.
 * - `resolveEventName` in `src/server/lilka/messages/domain/services/stable-agent-lifecycle.ts`
 *   maps the internal lifecycle to these named events.
 */

/** Display grouping only; the wire contract is the flat `HookEventName`. */
export type HookEventFamily = 'session' | 'message' | 'compression' | 'tool' | 'subagent';

/**
 * Creation choices offered for an event. These map to the underlying action kinds
 * (see `HookActionEditor`). "compression" is the native transform behavior.
 */
export type HookActionChoice = 'agent' | 'agency' | 'script' | 'compression';

export interface HookEventDescriptor {
  event: HookEventName;
  family: HookEventFamily;
  /** i18n key for the event label. */
  labelKey: string;
  /** i18n key describing what happens at this event. */
  helpKey: string;
  /** Action kinds/choices offered for this event. */
  actions: readonly HookActionChoice[];
}

const AGENT_AGENCY_SCRIPT = ['agent', 'agency', 'script'] as const;
const NONE: readonly HookActionChoice[] = [];

function labelKey(event: HookEventName): string {
  return `hooks.event.${event}`;
}
function helpKey(event: HookEventName): string {
  return `hooks.event.${event}.help`;
}
function descriptor(event: HookEventName, family: HookEventFamily, actions: readonly HookActionChoice[]): HookEventDescriptor {
  return { event, family, labelKey: labelKey(event), helpKey: helpKey(event), actions };
}

export const HOOK_EVENTS: readonly HookEventDescriptor[] = [
  // Session (root run) lifecycle.
  descriptor('session_start', 'session', AGENT_AGENCY_SCRIPT),
  descriptor('session_end', 'session', AGENT_AGENCY_SCRIPT),
  descriptor('session_reset', 'session', AGENT_AGENCY_SCRIPT),
  descriptor('run_cancel', 'session', NONE),
  // Subagent (run with parentRunId) lifecycle.
  descriptor('subagent_start', 'subagent', NONE),
  descriptor('subagent_stop', 'subagent', NONE),
  // Message lifecycle.
  descriptor('user_message_before', 'message', AGENT_AGENCY_SCRIPT),
  descriptor('user_message_after', 'message', AGENT_AGENCY_SCRIPT),
  descriptor('agent_message_before', 'message', AGENT_AGENCY_SCRIPT),
  descriptor('agent_message_after', 'message', AGENT_AGENCY_SCRIPT),
  descriptor('turn_interrupt', 'message', NONE),
  // Context compression.
  descriptor('context_limit_reached', 'compression', AGENT_AGENCY_SCRIPT),
  descriptor('context_history_prune', 'compression', AGENT_AGENCY_SCRIPT),
  descriptor('context_compression_before', 'compression', ['compression', 'agent', 'agency']),
  descriptor('context_compression_after', 'compression', AGENT_AGENCY_SCRIPT),
  // Tool calling.
  descriptor('tool_calling_before', 'tool', AGENT_AGENCY_SCRIPT),
  descriptor('tool_calling_after', 'tool', AGENT_AGENCY_SCRIPT),
  descriptor('tool_calling_error', 'tool', AGENT_AGENCY_SCRIPT),
] as const;

/** Ordered families for grouped display. */
export const HOOK_EVENT_FAMILIES: readonly HookEventFamily[] = ['session', 'subagent', 'message', 'compression', 'tool'];

export function findEvent(event: HookEventName): HookEventDescriptor | undefined {
  return HOOK_EVENTS.find((descriptor) => descriptor.event === event);
}

/** Descriptors grouped by family, preserving catalog order within each family. */
export function eventsByFamily(): Array<{ family: HookEventFamily; events: HookEventDescriptor[] }> {
  return HOOK_EVENT_FAMILIES.map((family) => ({ family, events: HOOK_EVENTS.filter((descriptor) => descriptor.family === family) }));
}

/** Action choices available for a given event. */
export function actionsForEvent(event: HookEventName): readonly HookActionChoice[] {
  return findEvent(event)?.actions ?? [];
}

/** The raw action kind a creation choice maps to (compression → transform). */
export function choiceToKind(choice: HookActionChoice): HookActionKind {
  return choice === 'compression' ? 'transform' : choice;
}
