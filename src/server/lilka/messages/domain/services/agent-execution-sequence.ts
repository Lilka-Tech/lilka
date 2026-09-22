import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import type { ResolvedExecutionEntry } from '@/server/shared/types/execution-sequence';

/** Returns the ordered, hydrated Engine plan captured for this Agent run. */
export function resolveAgentExecutionEntries(agent: AgentEntity): ResolvedExecutionEntry[] {
  return agent.resolvedExecutionSequence ?? [];
}

/** @deprecated Removed with the cognitive topology in T20. */
export function createSystem1RuntimeModel(agent: Pick<AgentEntity, 'id' | 'decisionModelId'>): ModelEntity {
  return Object.assign(new ModelEntity(), {
    id: agent.decisionModelId ?? agent.id,
    name: 'Decision runtime',
    supportsTools: true,
    supportsStreaming: true,
  });
}
