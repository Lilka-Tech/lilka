import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { MemoryContextBundle } from '@/server/lilka/memories/domain/services/memory-context.types';
import type { UUID } from '@/server/shared/types/uuid';

export abstract class MemoryContextContract {
  abstract buildContext(input: {
    agent?: AgentEntity;
    abortSignal?: AbortSignal;
    traceId?: string | null;
    userProfileId?: string | null;
    projectId?: UUID | null;
    conversationId?: UUID | null;
    query: string;
    retrieval?: boolean;
    respectScopeInjection?: boolean;
  }): Promise<MemoryContextBundle>;
}
