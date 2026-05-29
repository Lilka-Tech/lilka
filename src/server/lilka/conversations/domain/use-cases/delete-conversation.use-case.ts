import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { ConversationEntity } from '../entities/conversation.entity';
import { ConversationRepository } from '../repositories/conversation.repository';

@Injectable()
export class DeleteConversationUseCase {
  constructor(
    @InjectPinoLogger(DeleteConversationUseCase.name)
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
