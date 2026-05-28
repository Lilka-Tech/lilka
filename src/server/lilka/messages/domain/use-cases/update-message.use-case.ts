import type { UUID } from 'node:crypto';
import { BadRequestException, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { MessagesRepository } from '../repositories/messages.repository';

@Injectable()
export class UpdateMessageUseCase {
  constructor(
    private readonly messagesRepository: MessagesRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(input: { messageId: UUID; content: string }): Promise<{ conversationId: UUID; deletedCount: number; nextContent: string }> {
    this.logger.info(`Revising conversation from message: ${JSON.stringify({ messageId: input.messageId, contentLength: input.content.length })}`);
    const message = await this.messagesRepository.findById(input.messageId);
    if (!message.conversationId) {
      throw new BadRequestException(`Message ${input.messageId} does not belong to a conversation`);
    }
    if (message.role !== MessageRole.USER) {
      throw new BadRequestException(`Only user messages can revise a conversation`);
    }
    const deletedCount = await this.messagesRepository.deleteConversationMessagesFrom(message);
    this.logger.info(`Revised conversation from message: ${JSON.stringify({ messageId: input.messageId, conversationId: message.conversationId, deletedCount })}`);
    return { conversationId: message.conversationId, deletedCount, nextContent: input.content };
  }
}
