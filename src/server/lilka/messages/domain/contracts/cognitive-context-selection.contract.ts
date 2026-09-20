import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { MemoryContextBundle } from '@/server/lilka/memories/domain/services/memory-context.types';
import type { PreparedKnowledgeContext } from './knowledge-context.contract';

export type ContextSelectionInput = {
  agent: AgentEntity;
  memoryContext: MemoryContextBundle;
  knowledge: PreparedKnowledgeContext;
  query: string;
  abortSignal?: AbortSignal;
  traceId?: string | null;
};

export abstract class CognitiveContextSelectionContract {
  abstract select(input: ContextSelectionInput): Promise<{ memoryContext: MemoryContextBundle; knowledge: PreparedKnowledgeContext }>;
}
