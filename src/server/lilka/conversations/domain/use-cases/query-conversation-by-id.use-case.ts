import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { ConversationEntity } from '../entities/conversation.entity';
import { ConversationRepository } from '../repositories/conversation.repository';
import { ConversationLinkedTaskService } from '../services/conversation-linked-task.service';

@Injectable()
export class QueryConversationByIdUseCase {
  constructor(
    @InjectPinoLogger(QueryConversationByIdUseCase.name)
    private readonly logger: PinoLogger,
    private readonly conversationRepository: ConversationRepository,
    private readonly conversationLinkedTaskService: ConversationLinkedTaskService,
  ) {}

  async execute(id: UUID): Promise<ConversationEntity> {
    this.logger.info(`Querying conversation with id ${id}`);

    const conversation = await this.conversationRepository.findConversationById(id);
    const resolved = await this.conversationLinkedTaskService.ensureLinkedTask(conversation);

    this.logger.info(`Conversation with id ${id} found`);

    return resolved;
  }
}
