import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ConversationEntity } from '../entities/conversation.entity';
import { ConversationRepository } from '../repositories/conversation.repository';
import { UUID } from 'node:crypto';

@Injectable()
export class QueryConversationsUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly conversationRepository: ConversationRepository,
  ) {
  }

  async execute(options?: { projectId?: UUID }): Promise<ConversationEntity[]> {
    this.logger.info(`Querying conversations with options ${JSON.stringify(options ?? {})}`);

    const conversations = options?.projectId
      ? await this.conversationRepository.findAllByProjectId(options.projectId)
      : await this.conversationRepository.findAll();

    this.logger.info(`Conversations queried count=${conversations.length}`);

    return conversations;
  }
}
