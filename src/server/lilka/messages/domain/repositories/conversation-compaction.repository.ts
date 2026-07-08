import { type DeepPartial } from 'typeorm';
import type { UUID } from '@/server/shared/types/uuid';
import { ConversationCompactionEntity } from '../entities/conversation-compaction.entity';

export abstract class ConversationCompactionRepository {
  abstract findActiveByConversationId(conversationId: UUID): Promise<ConversationCompactionEntity | null>;
  abstract upsertActive(data: DeepPartial<ConversationCompactionEntity> & { conversationId: UUID; summary: string }): Promise<ConversationCompactionEntity>;
}
