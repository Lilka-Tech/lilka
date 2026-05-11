import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ConversationEntity } from '../entities/conversation.entity';
import { ConversationRepository } from '../repositories/conversation.repository';
import { UUID } from 'node:crypto';

@Injectable()
export class DeleteConversationUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly conversationRepository: ConversationRepository,
  ) {}

  async execute(id: UUID): Promise<ConversationEntity> {
    this.logger.info(`Deleting conversation with id ${id}`);

    const conversation = await this.conversationRepository.deleteConversation(id);

    this.logger.info(`Conversation with id ${id} deleted`);

    return conversation;
  }
}
