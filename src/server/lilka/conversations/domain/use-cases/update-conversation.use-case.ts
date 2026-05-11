import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { type DeepPartial } from 'typeorm';
import { ConversationEntity } from '../entities/conversation.entity';
import { ConversationRepository } from '../repositories/conversation.repository';
import { UUID } from 'node:crypto';

@Injectable()
export class UpdateConversationUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly conversationRepository: ConversationRepository,
  ) {
  }

  async execute({ id, ...data }: DeepPartial<ConversationEntity> & { id: UUID }): Promise<ConversationEntity> {
    this.logger.info(`Updating conversation with id ${id}`);

    return await this.conversationRepository.updateConversation(id, data);
  }
}
