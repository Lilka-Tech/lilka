import { Injectable, NotFoundException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { ConversationCreateData } from '../dtos/conversation.dto';
import { ConversationEntity } from '../entities/conversation.entity';
import { ConversationRepository } from '../repositories/conversation.repository';
import { QueryConversationByIdUseCase } from './query-conversation-by-id.use-case';

export type { ConversationCreateData };

@Injectable()
export class CreateConversationUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly conversationRepository: ConversationRepository,
    private readonly queryConversationByIdUseCase: QueryConversationByIdUseCase,
  ) {
    this.logger.setContext(CreateConversationUseCase.name);
  }

  async execute(data: ConversationCreateData): Promise<ConversationEntity> {
    this.logger.info(`input=${JSON.stringify({ title: data.title, kind: data.kind, surface: data.surface ?? 'chat', targetId: data.targetId })}`);
    try {
      const saved = await this.conversationRepository.create({
        title: data.title,
        kind: data.kind,
        surface: data.surface ?? 'chat',
        targetId: data.targetId,
        messages: [],
        pinned: false,
      });

      const result = await this.queryConversationByIdUseCase.execute(saved.id);
      if (!result) {
        this.logger.error(`error=Conversation ${saved.id} not found after creation`);
        throw new NotFoundException(`Conversation ${saved.id} not found`);
      }
      this.logger.info(`completed id=${result.id}`);
      return result;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
