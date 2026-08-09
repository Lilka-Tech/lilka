import type { UUID } from '@/server/shared/types/uuid';
import type { ConversationGenerationRunEntity } from '../entities/conversation-generation-run.entity';
import type { ConversationGenerationStatus } from '../services/conversation-generation-run.service';

export type ConversationGenerationRunUpsert = {
  id: UUID;
  conversationId?: UUID | null;
  agentId: UUID;
  status: ConversationGenerationStatus;
  startedAt: string;
  completedAt?: string | null;
  error?: string | null;
};

export abstract class ConversationGenerationRunRepository {
  abstract findById(id: UUID): Promise<ConversationGenerationRunEntity | null>;
  abstract findActiveByConversationId(conversationId: UUID): Promise<ConversationGenerationRunEntity | null>;
  abstract findByStatuses(statuses: ConversationGenerationStatus[]): Promise<ConversationGenerationRunEntity[]>;
  abstract findRecentByAgentId(agentId: UUID, options?: { projectId?: UUID; limit?: number }): Promise<ConversationGenerationRunEntity[]>;
  abstract upsert(data: ConversationGenerationRunUpsert): Promise<ConversationGenerationRunEntity>;
  abstract update(
    id: UUID,
    data: Partial<Pick<ConversationGenerationRunUpsert, 'conversationId' | 'status' | 'completedAt' | 'error'>>,
  ): Promise<ConversationGenerationRunEntity | null>;
}
