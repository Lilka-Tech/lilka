import { Injectable, NotFoundException, PayloadTooLargeException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { ConversationAppendMessageData } from '../dtos/conversation.dto';
import { ConversationEntity } from '../entities/conversation.entity';
import { ConversationRepository } from '../repositories/conversation.repository';
import { ConversationShareRepository } from '../repositories/conversation-share.repository';
import { QueryConversationByIdUseCase } from './query-conversation-by-id.use-case';

export type { ConversationAppendMessageData };

const MAX_MESSAGES_PER_CONVERSATION = 2000;

@Injectable()
export class AppendMessageUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly conversationRepository: ConversationRepository,
    private readonly queryConversationByIdUseCase: QueryConversationByIdUseCase,
    private readonly conversationShareRepository: ConversationShareRepository,
  ) {
    this.logger.setContext(AppendMessageUseCase.name);
  }

  async execute(data: ConversationAppendMessageData): Promise<ConversationEntity> {
    this.logger.info(`input=${JSON.stringify({ conversationId: data.conversationId, role: data.message.role })}`);
    try {
      const conversation = await this.conversationRepository.findById(data.conversationId);
      if (!conversation) {
        this.logger.error(`error=Conversation ${data.conversationId} not found`);
        throw new NotFoundException(`Conversation ${data.conversationId} not found`);
      }

      const existing = conversation.messages ?? [];
      if (existing.length >= MAX_MESSAGES_PER_CONVERSATION) {
        this.logger.error(`error=Conversation ${data.conversationId} reached message cap`);
        throw new PayloadTooLargeException(`Conversation has reached the maximum of ${MAX_MESSAGES_PER_CONVERSATION} messages`);
      }
      const nextMessages = [...existing, data.message];

      await this.conversationRepository.update(data.conversationId, {
        messages: nextMessages,
        updatedAt: new Date(),
      });

      // Tier-0: shares are immutable snapshots; user edits revoke them.
      // Scoped to user-originated writes (not assistant replies during
      // streaming) so a share created mid-thread isn't torn down before
      // the creator can copy the URL.
      if (data.message.role === 'user') {
        await this.conversationShareRepository.revokeAllForConversation(data.conversationId);
      }

      const [updated, updErr] = await this.queryConversationByIdUseCase.execute(data.conversationId);
      if (updErr || !updated) {
        this.logger.error(`error=Conversation ${data.conversationId} not found after append`);
        throw new NotFoundException(`Conversation ${data.conversationId} not found`);
      }

      this.logger.info(`completed messageCount=${nextMessages.length}`);
      return updated;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
