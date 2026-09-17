import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ContextCheckpointService } from '@/server/lilka/execution-traces/application/services/context-checkpoint.service';
import { compactStreamPartsForRead } from '@/server/lilka/messages/domain/services/stream-part-coalescence';
import type { UUID } from '@/server/shared/types/uuid';
import { ConversationEntity } from '../entities/conversation.entity';
import { ConversationRepository } from '../repositories/conversation.repository';
import { ConversationLinkedTaskService } from '../services/conversation-linked-task.service';
import { toConversationResponse } from '../services/conversation-response.mapper';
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

  async execute(id: UUID): Promise<ConversationEntity> {
    this.logger.info(`Querying conversation with id ${id}`);

    const conversation = await this.conversationRepository.findConversationById(id);
    for (const message of conversation.messages ?? []) {
      if (message.streamParts?.length) {
        message.streamParts = compactStreamPartsForRead(message.streamParts);
      }
      // Surface the stable author id under the portable `authorId` name for the client.
      (message as { authorId?: string | null }).authorId = message.actorUserId ?? null;
    }
    const resolved = await this.conversationLinkedTaskService.ensureLinkedTask(conversation);
    const contextCheckpoints = (await this.contextCheckpoints.findByOwner('conversation', id))
      .filter((checkpoint) => checkpoint.status === 'completed' && Boolean(checkpoint.summary?.trim()))
      .map((checkpoint) => {
        const metadata = checkpoint.modelMetadata ?? {};
        const backend = metadata.backend === 'acp' ? ('acp' as const) : ('model' as const);
        const sourceMessageIds = checkpoint.sourceReferences.flatMap((reference) =>
          reference.startsWith('message:') ? [reference.slice('message:'.length)] : [],
        );
        return {
          id: checkpoint.id,
          version: checkpoint.version,
          summary: checkpoint.summary as string,
          createdAt: checkpoint.createdAt,
          sourceMessageIds,
          sourceMessageCount: sourceMessageIds.length,
          coveredUntilMessageId: sourceMessageIds.at(-1) ?? null,
          tokensBefore: checkpoint.tokensBefore,
          summaryTokens: checkpoint.summaryTokens,
          retainedTokens: checkpoint.retainedTokens,
          tokensAfter: checkpoint.tokensAfter,
          fallbackUsed: checkpoint.reason.includes('fallback'),
          backend,
          continuity: backend === 'acp' ? ('not_retransmitted' as const) : ('replaced' as const),
        };
      });

    this.logger.info(`Conversation with id ${id} found`);

    return toConversationResponse(resolved, {
      contextCheckpoints,
      transitions: this.transitions.list(resolved),
    });
  }
}
