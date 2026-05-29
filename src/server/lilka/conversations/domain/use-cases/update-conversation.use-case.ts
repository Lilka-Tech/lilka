import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { type DeepPartial } from 'typeorm';
import type { UUID } from '@/server/shared/types/uuid';
import { ConversationEntity } from '../entities/conversation.entity';
import { ConversationRepository } from '../repositories/conversation.repository';

@Injectable()
export class UpdateConversationUseCase {
  constructor(
    @InjectPinoLogger(UpdateConversationUseCase.name)
    private readonly logger: PinoLogger,
    private readonly conversationRepository: ConversationRepository,
  ) {}

  async execute({ id, ...data }: DeepPartial<ConversationEntity> & { id: UUID }): Promise<ConversationEntity> {
    this.logger.info(`Updating conversation with id ${id}`);

    return await this.conversationRepository.updateConversation(id, data);
  }
}
