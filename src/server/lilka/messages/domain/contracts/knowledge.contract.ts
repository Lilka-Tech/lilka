import type { UUID } from '@/server/shared/types/uuid';

export abstract class KnowledgeContract {
  abstract retrieveKnowledge(knowledgeBaseIds: UUID[], query: string, limit?: number): Promise<{ content: string }[]>;
}
