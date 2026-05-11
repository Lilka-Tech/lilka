import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { type DeepPartial } from 'typeorm';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { ConversationEntity } from '../entities/conversation.entity';
import { ConversationRepository } from '../repositories/conversation.repository';

@Injectable()
export class CreateConversationUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly conversationRepository: ConversationRepository,
  ) {

  }

  async execute(data: DeepPartial<ConversationEntity>): Promise<ConversationEntity> {
    this.logger.info(`Creating conversation with title ${data.title}`);

    const conversation = await this.conversationRepository.createConversation({
      title: data.title,
      kind: data.kind,
      surface: data.surface ?? ConversationSurface.CHAT,
      projectId: data.projectId ?? null,
    });

    this.logger.info(`Conversation with id ${conversation.id} created`);

    return conversation;
  }
}
