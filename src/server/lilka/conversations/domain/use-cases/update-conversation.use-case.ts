import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ConversationEntity } from '../entities/conversation.entity';
import { ConversationRepository } from '../repositories/conversation.repository';
import type { ConversationUpdateData } from '../types/conversation.type';
import { QueryConversationByIdUseCase } from './query-conversation-by-id.use-case';

export type { ConversationUpdateData };

@Injectable()
export class UpdateConversationUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly conversationRepository: ConversationRepository,
    private readonly queryConversationByIdUseCase: QueryConversationByIdUseCase,
  ) {
    this.logger.setContext(UpdateConversationUseCase.name);
  }

  async execute(data: ConversationUpdateData): Promise<ConversationEntity | null> {
    this.logger.info(`input=${JSON.stringify({ id: data.id })}`);
    try {
      const updateData = Object.fromEntries(Object.entries(data).filter(([k, v]) => v !== undefined && k !== 'id')) as Partial<ConversationEntity>;

      if (Object.keys(updateData).length > 0) {
        await this.conversationRepository.update(data.id, { ...updateData, updatedAt: new Date() });
      }

      const result = await this.queryConversationByIdUseCase.execute(data.id);
      this.logger.info(`completed`);
      return result;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
