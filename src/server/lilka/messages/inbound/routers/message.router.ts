import { BadRequestException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Options, type ProcedureOptions, Query, Router, Subscription } from 'nestjs-trpc';
import { ConversationRepository } from '@/server/lilka/conversations/domain/repositories/conversation.repository';
import { AgentCapabilityResolverService } from '../../domain/services/agent-capability-resolver.service';
import { ConversationGenerationRunService } from '../../domain/services/conversation-generation-run.service';
import { ConversationGenerationSubscribeGuardService } from '../../domain/services/conversation-generation-subscribe-guard.service';
import { MessageStreamService } from '../../domain/services/message-stream.service';
import { UpdateMessageUseCase } from '../../domain/use-cases/update-message.use-case';
import { toTaskMessageStreamEvent } from '../../inbound/mappers/task-message-stream.mapper';
import {
  ConversationGenerationConversationIdSchema,
  ActiveConversationGenerationsInputSchema,
  ActiveConversationGenerationsResponseSchema,
  type ActiveConversationGenerationsInput,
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
    readonly _conversations: ConversationRepository,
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
    const attachments = (data.attachments ?? []).flatMap((attachment) => {
      if (!attachment.path) return [];
      return [{ path: attachment.path }];
    });
    const uploadedAttachmentParts = (data.attachments ?? []).filter((attachment) => !attachment.path).map(toUploadedAttachmentPart);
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
    input: ConversationGenerationConversationIdSchema,
    output: ConversationGenerationRunSchema.nullable(),
  })
  queryLatestConversationGeneration(@Input() data: ConversationGenerationConversationInput) {
    return this.conversationGenerationRuns.queryLatestByConversationId(data.conversationId);
  }

  @Query({
    input: ActiveConversationGenerationsInputSchema,
    output: ActiveConversationGenerationsResponseSchema,
  })
  queryActiveConversationGenerations(@Input() data: ActiveConversationGenerationsInput) {
    return { conversationIds: this.conversationGenerationRuns.queryActiveConversationIds(data.conversationIds) };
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
