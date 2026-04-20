import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ConversationEntity } from '../entities/conversation.entity';
import { ConversationRepository } from '../repositories/conversation.repository';

@Injectable()
export class QueryConversationsUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly conversationRepository: ConversationRepository,
  ) {
    this.logger.setContext(QueryConversationsUseCase.name);
  }

  async execute(): Promise<ConversationEntity[]> {
    this.logger.info(`input=${JSON.stringify({})}`);
    try {
      const conversations = await this.conversationRepository.findAll();
      this.logger.info(`completed count=${conversations.length}`);
      return conversations;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
