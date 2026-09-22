import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { ResolvedExecutionEntry } from '@/server/shared/types/execution-sequence';

/** Returns the ordered, hydrated Engine plan captured for this Agent run. */
export function resolveAgentExecutionEntries(agent: AgentEntity): ResolvedExecutionEntry[] {
  return agent.resolvedExecutionSequence ?? [];
}
