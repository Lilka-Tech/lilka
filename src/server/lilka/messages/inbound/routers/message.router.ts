import { BadRequestException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Options, type ProcedureOptions, Query, Router, Subscription } from 'nestjs-trpc';
import { ActionSurfacePluginRegistryService } from '@/server/lilka/messages/domain/action-surface/action-surface-plugin-registry.service';
import { ConversationRepository } from '@/server/lilka/conversations/domain/repositories/conversation.repository';
import { ConversationContextCheckpointSchema } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import type { ConversationContextCheckpoint } from '@/server/shared/types/message-generation.type';
import { AgentContract } from '../../domain/contracts/agent.contract';
import { AgentCapabilityResolverService } from '../../domain/services/agent-capability-resolver.service';
import { ConversationGenerationRunService } from '../../domain/services/conversation-generation-run.service';
import { ConversationGenerationSubscribeGuardService } from '../../domain/services/conversation-generation-subscribe-guard.service';
import { MessageStreamService } from '../../domain/services/message-stream.service';
import { PrepareConversationContextUseCase } from '../../domain/use-cases/prepare-conversation-context.use-case';
import { UpdateMessageUseCase } from '../../domain/use-cases/update-message.use-case';
import { toTaskMessageStreamEvent } from '../../inbound/mappers/task-message-stream.mapper';
import {
  type ActiveConversationGenerationsInput,
  ActiveConversationGenerationsInputSchema,
  ActiveConversationGenerationsResponseSchema,
  type CancelConversationGenerationInput,
  CancelConversationGenerationInputSchema,
  type CompactConversationContextInput,
  CompactConversationContextInputSchema,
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
  type RespondAcpUserPromptInput,
  RespondAcpUserPromptInputSchema,
  RespondAcpUserPromptResponseSchema,
  type ResumeClosedExecutionInput,
  ResumeClosedExecutionInputSchema,
  StartConversationGenerationResponseSchema,
  SubscriptionConversationGenerationInput,
  SubscriptionConversationStreamInput,
  type SubscriptionTaskMessageStream,
  SubscriptionTaskMessageStreamInput,
  type UpdateMessageInput,
  UpdateMessageInputSchema,
} from '../dtos/message.dto';
import { ActionSurfacePluginCatalogSchema, type ActionSurfacePluginCatalogItem } from '../dtos/action-surface-plugin.dto';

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
    private readonly agents: AgentContract,
    private readonly prepareConversationContext: PrepareConversationContextUseCase,
    readonly _conversations: ConversationRepository,
    private readonly actionSurfacePlugins: ActionSurfacePluginRegistryService,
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
    input: CancelConversationGenerationInputSchema,
    output: ConversationGenerationRunSchema,
  })
  cancelConversationGeneration(@Input() data: CancelConversationGenerationInput) {
    this.logger.debug(`input=${JSON.stringify(data)}`);
    return this.conversationGenerationRuns.cancel(data);
  }

  @Mutation({
    input: RespondAcpUserPromptInputSchema,
    output: RespondAcpUserPromptResponseSchema,
  })
  respondAcpUserPrompt(@Input() data: RespondAcpUserPromptInput) {
    this.logger.debug(`input=${JSON.stringify({ ...data, answers: data.answers?.length ?? 0 })}`);
    return this.conversationGenerationRuns.respondAcpUserPrompt(data);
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

  @Mutation({
    input: CompactConversationContextInputSchema,
    output: ConversationContextCheckpointSchema.nullable(),
  })
  async compactConversationContextNow(@Input() data: CompactConversationContextInput): Promise<ConversationContextCheckpoint | null> {
    const conversation = await this._conversations.findConversationById(data.conversationId);
    if (!conversation.targetId) throw new BadRequestException('Conversation has no agent configured');
    const agent = await this.agents.queryAgentById(conversation.targetId);
    const backend =
      agent.type === AgentType.ACP || agent.type === AgentType.SYSTEM || Boolean(agent.acpCommand) || Boolean(agent.acpProvider) ? 'acp' : 'model';
    const checkpoint = await this.prepareConversationContext.compactNow({
      conversationId: data.conversationId,
      backend,
      model: agent.model ?? undefined,
      projectId: conversation.projectId,
      focusInstruction: data.focusInstruction,
    });
    if (!checkpoint?.summary) return null;
    const sourceMessageIds = checkpoint.sourceReferences.flatMap((reference) => (reference.startsWith('message:') ? [reference.slice('message:'.length)] : []));
    return {
      id: checkpoint.id,
      version: checkpoint.version,
      summary: checkpoint.summary,
      createdAt: checkpoint.createdAt.toISOString(),
      sourceMessageIds,
      sourceMessageCount: sourceMessageIds.length,
      coveredUntilMessageId: sourceMessageIds.at(-1) ?? null,
      tokensBefore: checkpoint.tokensBefore,
      summaryTokens: checkpoint.summaryTokens,
      retainedTokens: checkpoint.retainedTokens,
      tokensAfter: checkpoint.tokensAfter,
      fallbackUsed: checkpoint.reason.includes('fallback'),
      backend,
      continuity: backend === 'acp' ? 'not_retransmitted' : 'replaced',
    };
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

  @Mutation({ input: ResumeClosedExecutionInputSchema, output: ConversationGenerationRunSchema })
  async resumeClosedExecution(@Input() data: ResumeClosedExecutionInput) {
    return this.conversationGenerationRuns.resumeClosedExecution(data);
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

  @Query({
    output: ActionSurfacePluginCatalogSchema,
  })
  queryActionSurfacePlugins(): ActionSurfacePluginCatalogItem[] {
    return this.actionSurfacePlugins.listCatalog();
  }
}
