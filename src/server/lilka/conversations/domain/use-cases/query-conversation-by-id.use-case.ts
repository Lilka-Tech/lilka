import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ContextCheckpointService } from '@/server/lilka/messages/journal/application/services/context-checkpoint.service';
import type { UUID } from '@/server/shared/types/uuid';
import { ConversationRepository } from '../repositories/conversation.repository';
import { ConversationLinkedTaskService } from '../services/conversation-linked-task.service';
import { ConversationTransitionService } from '../services/conversation-transition.service';

@Injectable()
export class QueryConversationByIdUseCase {
  constructor(
    @InjectPinoLogger(QueryConversationByIdUseCase.name)
    private readonly logger: PinoLogger,
    private readonly conversationRepository: ConversationRepository,
    private readonly conversationLinkedTaskService: ConversationLinkedTaskService,
    private readonly contextCheckpoints: ContextCheckpointService,
    private readonly transitions: ConversationTransitionService,
  ) {}

  checkpointPage(id: string, beforeVersion?: number, limit?: number) {
    return this.contextCheckpoints.presentationPage(id, beforeVersion, limit);
  }
  checkpointRange(id: string, checkpointId: string, field: 'summary' | 'sourceReferences', offset?: number, limitBytes?: number) {
    return this.contextCheckpoints.presentationRange(id, checkpointId, field, offset, limitBytes);
  }
  async execute(id: UUID) {
    this.logger.info(`Querying conversation with id ${id}`);

    const conversation = await this.conversationRepository.findConversationMetadataById(id);
    const resolved = await this.conversationLinkedTaskService.ensureLinkedTask(conversation);
    const checkpointPage = await this.contextCheckpoints.presentationPage(id);
    const contextCheckpoints = checkpointPage.checkpoints;

    this.logger.info(`Conversation with id ${id} found`);

    const { transitionLog: _transitionLog, ...response } = resolved;
    return {
      ...response,
      messages: [],
      contextCheckpoints,
      contextCheckpointCursor: checkpointPage.nextVersion,
      transitions: this.transitions.list(resolved),
    };
  }
}
