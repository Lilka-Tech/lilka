import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { ConversationEntity } from '../entities/conversation.entity';
import { ConversationRepository } from '../repositories/conversation.repository';

@Injectable()
export class QueryConversationsUseCase {
  constructor(
    @InjectPinoLogger(QueryConversationsUseCase.name)
    private readonly logger: PinoLogger,
    private readonly conversationRepository: ConversationRepository,
  ) {}

  async execute(options?: { projectId?: UUID }): Promise<ConversationEntity[]> {
    this.logger.info(`Querying conversations with options ${JSON.stringify(options ?? {})}`);

    const conversations = options?.projectId
      ? await this.conversationRepository.findAllByProjectId(options.projectId)
      : await this.conversationRepository.findAll();

    this.logger.info(`Conversations queried count=${conversations.length}`);

    return conversations;
  }

  async querySideChildren(parentConversationId: UUID): Promise<ConversationEntity[]> {
    this.logger.info(`Querying side chats for parent ${parentConversationId}`);

    const children = await this.conversationRepository.findSideChildren(parentConversationId);

    this.logger.info(`Side chats queried count=${children.length}`);

    return children;
  }
}
