import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { ResolvedExecutionEntry } from '@/server/shared/types/execution-sequence';

/** Returns the ordered, hydrated Engine plan captured for this Agent run. */
export function resolveAgentExecutionEntries(agent: AgentEntity): ResolvedExecutionEntry[] {
  return agent.resolvedExecutionSequence ?? [];
}

/**
 * Hook-only override: the first model engine becomes the explicitly referenced
 * model, while later fallbacks and ACP engines keep their place. A sequence with
 * no model engine is returned unchanged.
 */
export function applyHookModelOverride(entries: ResolvedExecutionEntry[], model?: { id: string } | null): ResolvedExecutionEntry[] {
  if (!model) return entries;
  const index = entries.findIndex((entry) => entry.type === 'model');
  if (index < 0) return entries;
  return entries.map((entry, position) => (position === index ? { type: 'model', id: model.id as ResolvedExecutionEntry['id'], entity: model } : entry));
}

/**
 * Explicit per-run model override: runs cleanly with the specified model even
 * when the agent has an empty or non-model execution sequence.
 */
export function applyModelOverride(entries: ResolvedExecutionEntry[], model?: { id: string } | null): ResolvedExecutionEntry[] {
  if (!model) return entries;
  return [{ type: 'model', id: model.id as ResolvedExecutionEntry['id'], entity: model }];
}
