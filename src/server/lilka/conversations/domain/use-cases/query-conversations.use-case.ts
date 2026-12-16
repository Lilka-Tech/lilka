import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { HomeDotAgentsConversationService } from '../../application/services/home-dotagents-conversation.service';
import { ConversationEntity } from '../entities/conversation.entity';
import { ConversationRepository } from '../repositories/conversation.repository';

@Injectable()
export class QueryConversationsUseCase {
  constructor(
    @InjectPinoLogger(QueryConversationsUseCase.name)
    private readonly logger: PinoLogger,
    private readonly conversationRepository: ConversationRepository,
    @Optional()
    private readonly homeDotAgents?: HomeDotAgentsConversationService,
  ) {}

  async execute(options?: { projectId?: UUID; scope?: 'all' | 'home' }): Promise<ConversationEntity[]> {
    this.logger.info(`Querying conversations with options ${JSON.stringify(options ?? {})}`);

    if (options?.projectId) {
      const conversations = await this.conversationRepository.findAllByProjectId(options.projectId);
      this.logger.info(`Conversations queried count=${conversations.length}`);
      return conversations;
    }

    if (options?.scope === 'home') {
      await this.homeDotAgents?.syncFromUserAgentsDir().catch((error) => {
        this.logger.warn(`Home ~/.agents conversation sync skipped: ${error instanceof Error ? error.message : String(error)}`);
      });
      const conversations = await this.conversationRepository.findAllHome();
      this.logger.info(`Home conversations queried count=${conversations.length}`);
      return conversations;
    }

    const conversations = await this.conversationRepository.findAll();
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
