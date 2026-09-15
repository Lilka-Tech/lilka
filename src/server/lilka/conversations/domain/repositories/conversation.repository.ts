import { type DeepPartial } from 'typeorm';
import type { UUID } from '@/server/shared/types/uuid';
import { ConversationEntity } from '../entities/conversation.entity';

export abstract class ConversationRepository {
  abstract findAll(options?: { limit?: number; offset?: number; includeChildren?: boolean }): Promise<ConversationEntity[]>;
  abstract findAllByProjectId(projectId: UUID, options?: { limit?: number; offset?: number; includeChildren?: boolean }): Promise<ConversationEntity[]>;
  abstract findSideChildren(parentConversationId: UUID): Promise<ConversationEntity[]>;
  abstract findConversationById(id: UUID): Promise<ConversationEntity>;
  abstract createConversation(data: DeepPartial<ConversationEntity>): Promise<ConversationEntity>;
  abstract updateConversation(id: UUID, data: DeepPartial<ConversationEntity>): Promise<ConversationEntity>;
  abstract deleteConversation(id: UUID): Promise<ConversationEntity>;
}
