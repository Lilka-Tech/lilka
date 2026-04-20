import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ConversationRepository } from '../repositories/conversation.repository';

@Injectable()
export class DeleteConversationUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly conversationRepository: ConversationRepository,
  ) {
    this.logger.setContext(DeleteConversationUseCase.name);
  }

  async execute(id: string): Promise<void> {
    this.logger.info(`input=${JSON.stringify({ id })}`);
    try {
      await this.conversationRepository.delete(id);
      this.logger.info(`completed`);
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
