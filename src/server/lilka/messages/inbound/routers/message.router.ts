import { BadRequestException, ConflictException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Options, type ProcedureOptions, Query, Router, Subscription } from 'nestjs-trpc';
import { ChangeScopeService } from '@/server/lilka/change-scopes/domain/services/change-scope.service';
import { ProjectChangeIndexService } from '@/server/lilka/change-scopes/domain/services/project-change-index.service';
import { GetConversationChangesUseCase } from '@/server/lilka/conversation-changes/domain/use-cases/get-conversation-changes.use-case';
import { ConversationRepository } from '@/server/lilka/conversations/domain/repositories/conversation.repository';
import { AgentCapabilityResolverService } from '../../domain/services/agent-capability-resolver.service';
import { ConversationGenerationRunService } from '../../domain/services/conversation-generation-run.service';
import { ConversationGenerationSubscribeGuardService } from '../../domain/services/conversation-generation-subscribe-guard.service';
import { MessageStreamService } from '../../domain/services/message-stream.service';
import { UpdateMessageUseCase } from '../../domain/use-cases/update-message.use-case';
import { toTaskMessageStreamEvent } from '../../inbound/mappers/task-message-stream.mapper';
import {
  ConversationGenerationConversationIdSchema,
  type ConversationGenerationConversationInput,
  ConversationGenerationRunHistorySchema,
  ConversationGenerationRunIdSchema,
  type ConversationGenerationRunInput,
  ConversationGenerationRunSchema,
  type ConversationGenerationSubscriptionInput,
  type ConversationStreamAttachmentInput,
  type ConversationStreamInput,
  type QueryConversationGenerationRunsByAgentInput,
  QueryConversationGenerationRunsByAgentInputSchema,
  type QueryHasGithubPrCapabilityInput,
  QueryHasGithubPrCapabilityInputSchema,
  type QueryHasGithubPrCapabilityOutput,
  QueryHasGithubPrCapabilityOutputSchema,
  StartConversationGenerationResponseSchema,
  SubscriptionConversationGenerationInput,
  SubscriptionConversationStreamInput,
  type SubscriptionTaskMessageStream,
  SubscriptionTaskMessageStreamInput,
  type UpdateMessageInput,
  UpdateMessageInputSchema,
} from '../dtos/message.dto';

function toUploadedAttachmentPart(attachment: ConversationStreamAttachmentInput) {
  if (attachment.kind === 'review-comment') {
    const { kind: _kind, ...reviewComment } = attachment;
    return { type: 'review-comment' as const, ...reviewComment };
  }
  if (!attachment.id) throw new BadRequestException('Conversation stream attachments require id or path');
  return {
    type: 'file' as const,
    mediaType: attachment.mimeType ?? 'application/octet-stream',
    url: `attachment://${attachment.id}`,
    delivery: 'text' as const,
    textPreview: attachment.name ? `Uploaded attachment: ${attachment.name}` : `Uploaded attachment: ${attachment.id}`,
    name: attachment.name,
    size: attachment.size,
  };
}

async function assertReviewCommentsAreCurrent(
  data: ConversationStreamInput,
  conversationChanges: GetConversationChangesUseCase,
  conversations: ConversationRepository,
  scopeIndex: ProjectChangeIndexService,
  scopes: ChangeScopeService,
): Promise<void> {
  const comments = (data.attachments ?? []).filter((attachment) => attachment.kind === 'review-comment');
  if (comments.length === 0) return;
  if (!data.conversationId) throw new ConflictException('O comentário de revisão precisa estar associado a uma conversa existente.');
  const conversation = await conversations.findConversationById(data.conversationId);
  const projectId = conversation.projectId ?? data.projectId;
  if (!projectId) throw new ConflictException('Não foi possível validar a versão das alterações deste comentário.');
  const scopedComments = comments.filter((comment) => comment.scopeId);
  if (scopedComments.length) {
    const staleScope = await Promise.all(
      scopedComments.map(async (comment) => {
        const scope = await scopes.requireScope(comment.scopeId as string);
        if (scope.projectId !== projectId) return true;
        const current = await scopeIndex.queryScopeDiff(scope.id);
        return comment.snapshotId !== current.snapshotId || comment.changeVersion !== current.changeVersion;
      }),
    );
    if (staleScope.some(Boolean))
      throw new ConflictException('As alterações mudaram desde que o comentário foi criado. Atualize o diff e revise o comentário antes de enviar.');
  }
  const legacyComments = comments.filter((comment) => !comment.scopeId);
  if (!legacyComments.length) return;
  const current = await conversationChanges.execute(data.conversationId, projectId);
  const stale = legacyComments.some((comment) => comment.revisionId !== current.revisionId || comment.diffVersion !== current.diffVersion);
  if (stale) throw new ConflictException('As alterações mudaram desde que o comentário foi criado. Atualize o diff e revise o comentário antes de enviar.');
}

@Router()
export class MessageRouter {
  constructor(
    @InjectPinoLogger(MessageRouter.name)
    private readonly logger: PinoLogger,
    private readonly conversationGenerationRuns: ConversationGenerationRunService,
    private readonly conversationGenerationSubscribeGuard: ConversationGenerationSubscribeGuardService,
    private readonly updateMessageUseCase: UpdateMessageUseCase,
    private readonly messageStream: MessageStreamService,
    private readonly agentCapabilityResolver: AgentCapabilityResolverService,
    private readonly conversationChanges: GetConversationChangesUseCase,
    private readonly conversations: ConversationRepository,
    private readonly scopeIndex: ProjectChangeIndexService,
    private readonly scopes: ChangeScopeService,
  ) {}

  @Mutation({
    input: SubscriptionConversationStreamInput,
    output: StartConversationGenerationResponseSchema,
  })
  async startConversationGeneration(@Input() data: ConversationStreamInput) {
    this.logger.debug(`input=${JSON.stringify({ ...data, userPrompt: `[${data.userPrompt.length} chars]` })}`);
    if (!data.agentId) {
      throw new BadRequestException('agentId is required to start an assistant reply');
    }
    await assertReviewCommentsAreCurrent(data, this.conversationChanges, this.conversations, this.scopeIndex, this.scopes);
    const attachments = (data.attachments ?? []).flatMap((attachment) => {
      if (attachment.kind === 'review-comment' || !attachment.path) return [];
      return [{ path: attachment.path }];
    });
    const uploadedAttachmentParts = (data.attachments ?? [])
      .filter((attachment) => attachment.kind === 'review-comment' || !attachment.path)
      .map(toUploadedAttachmentPart);
    const run = await this.conversationGenerationRuns.start({
      ...data,
      agentId: data.agentId,
      attachments,
      uploadedAttachmentParts,
    });
    this.logger.debug(`completed runId=${run.runId}`);
    return run;
  }

  @Subscription({
    input: SubscriptionConversationGenerationInput,
  })
  async *subscribeConversationGeneration(@Input() data: ConversationGenerationSubscriptionInput, @Options() options: ProcedureOptions) {
    this.logger.debug(`input=${JSON.stringify(data)}`);
    const prepared = await this.conversationGenerationSubscribeGuard.prepare(data.runId, data.fromEventIndex);
    for (const chunk of prepared.replay) {
      yield chunk;
    }
    if (!prepared.continueLive) return;

    for await (const chunk of this.conversationGenerationRuns.subscribe(data.runId, options.signal, { fromEventIndex: data.fromEventIndex })) {
      yield chunk;
    }
  }

  @Mutation({
    input: ConversationGenerationRunIdSchema,
    output: ConversationGenerationRunSchema,
  })
  cancelConversationGeneration(@Input() data: ConversationGenerationRunInput) {
    this.logger.debug(`input=${JSON.stringify(data)}`);
    return this.conversationGenerationRuns.cancel(data.runId);
  }

  @Query({
    input: ConversationGenerationConversationIdSchema,
    output: ConversationGenerationRunSchema.nullable(),
  })
  queryActiveConversationGeneration(@Input() data: ConversationGenerationConversationInput) {
    this.logger.debug(`input=${JSON.stringify(data)}`);
    return this.conversationGenerationRuns.queryActiveByConversationId(data.conversationId);
  }

  @Query({
    input: ConversationGenerationRunIdSchema,
    output: ConversationGenerationRunSchema.nullable(),
  })
  async queryConversationGenerationRun(@Input() data: ConversationGenerationRunInput) {
    this.logger.debug(`input=${JSON.stringify(data)}`);
    return this.conversationGenerationRuns.queryRunById(data.runId);
  }

  @Query({
    input: QueryConversationGenerationRunsByAgentInputSchema,
    output: ConversationGenerationRunHistorySchema.array(),
  })
  async queryConversationGenerationRunsByAgent(@Input() data: QueryConversationGenerationRunsByAgentInput) {
    this.logger.debug(`input=${JSON.stringify({ agentId: data.agentId, projectId: data.projectId, limit: data.limit })}`);
    return this.conversationGenerationRuns.queryRecentByAgentId(data);
  }

  @Mutation({
    input: UpdateMessageInputSchema,
  })
  async updateMessage(@Input() data: UpdateMessageInput) {
    this.logger.debug(`input=${JSON.stringify({ id: data.id, fields: Object.keys(data).filter((key) => key !== 'id') })}`);
    return this.updateMessageUseCase.execute(data);
  }

  @Subscription({
    input: SubscriptionTaskMessageStreamInput,
  })
  async *subscribeTaskMessageStream(@Input() data: SubscriptionTaskMessageStream, @Options() options: ProcedureOptions) {
    this.logger.debug(`input=${JSON.stringify(data)}`);
    for await (const event of this.messageStream.subscribeTask(data.taskId, options.signal, {
      executionId: data.executionId,
      fromSequence: data.fromSequence,
    })) {
      yield toTaskMessageStreamEvent(event);
    }
  }

  @Query({
    input: QueryHasGithubPrCapabilityInputSchema,
    output: QueryHasGithubPrCapabilityOutputSchema,
  })
  async queryHasGithubPrCapability(@Input() data: QueryHasGithubPrCapabilityInput): Promise<QueryHasGithubPrCapabilityOutput> {
    this.logger.debug(`input=${JSON.stringify(data)}`);
    const hasGithubMcp = await this.agentCapabilityResolver.hasGithubPrCapableMcp(data.agentId);
    return { hasGithubMcp };
  }
}
