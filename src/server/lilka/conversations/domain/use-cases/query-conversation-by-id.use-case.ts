import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ConversationEntity } from '../entities/conversation.entity';
import { ConversationRepository } from '../repositories/conversation.repository';

@Injectable()
export class QueryConversationByIdUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly conversationRepository: ConversationRepository,
  ) {
    this.logger.setContext(QueryConversationByIdUseCase.name);
  }

  async execute(id: string): Promise<ConversationEntity | null> {
    this.logger.info(`input=${JSON.stringify({ id })}`);
    try {
      const conversation = await this.conversationRepository.findById(id);
      this.logger.info(`completed found=${conversation !== null}`);
      return conversation;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
