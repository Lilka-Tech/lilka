import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ConversationEntity } from '../entities/conversation.entity';
import { ConversationRepository } from '../repositories/conversation.repository';
import { UUID } from 'node:crypto';

@Injectable()
export class AppendConversationMessageUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly conversationRepository: ConversationRepository,
  ) {
    this.logger.setContext(AppendConversationMessageUseCase.name);
  }

  async execute(conversationId: UUID, input: string, output: string): Promise<ConversationEntity> {
    this.logger.info(`Appending message to conversation ${conversationId}`);

    const conversation = await this.conversationRepository.appendConversationMessage(conversationId, input, output);

    this.logger.info(`Message appended to conversation ${conversationId}`);

    return conversation;
  }
}
