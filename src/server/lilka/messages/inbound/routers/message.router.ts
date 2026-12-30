import { BadRequestException, NotFoundException, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Options, type ProcedureOptions, Query, Router, Subscription } from 'nestjs-trpc';
import { z } from 'zod';
import { assertAgentProjectScope } from '@/server/lilka/agents/domain/agent-project-scope';
import { ConversationRepository } from '@/server/lilka/conversations/domain/repositories/conversation.repository';
import { ConversationContextCheckpointSchema } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';
import { ExplorationRunnerService } from '@/server/lilka/exploration/application/services/exploration-runner.service';
import { SubmitA2uiActionUseCase } from '@/server/lilka/messages/domain/use-cases/submit-a2ui-action.use-case';
import { isSystemOneCognitiveKind } from '@/server/shared/enums/agents/agent-cognitive-kind.enum';
import { ExecutionTargetRefSchema } from '@/server/shared/types/execution-target.type';
import type { ConversationContextCheckpoint } from '@/server/shared/types/message-generation.type';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { AgentContract } from '../../domain/contracts/agent.contract';
import { MessagesRepository } from '../../domain/repositories/messages.repository';
import { AgentCapabilityResolverService } from '../../domain/services/agent-capability-resolver.service';
import { resolveAgentExecutionEntries } from '../../domain/services/agent-execution-sequence';
import { ConversationGenerationRunService } from '../../domain/services/conversation-generation-run.service';
import { ConversationGenerationSubscribeGuardService } from '../../domain/services/conversation-generation-subscribe-guard.service';
import { ExecutionTargetResolverService } from '../../domain/services/execution-target-resolver.service';
import { diagnoseExecutor } from '../../domain/services/executor-readiness';
import { MessageJournalReferenceService } from '../../domain/services/message-journal-reference.service';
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
  type ContinueConversationGenerationInput,
  ContinueConversationGenerationInputSchema,
  ConversationClosedExecutionDetailsSchema,
  ConversationGenerationConversationIdSchema,
  type ConversationGenerationConversationInput,
  ConversationGenerationReplayPageSchema,
  ConversationGenerationRunHistorySchema,
  ConversationGenerationRunIdSchema,
  type ConversationGenerationRunInput,
  ConversationGenerationRunSchema,
  type ConversationGenerationSubscriptionInput,
  ConversationMessageContentRangeSchema,
  ConversationMessageDetailSchema,
  ConversationMessagesPageSchema,
  type ConversationStreamAttachmentInput,
  type ConversationStreamInput,
  GenerationResourceDiagnosticsSchema,
  MessageJournalReferencePageSchema,
  QueryConversationClosedExecutionDetailsSchema,
  QueryConversationGenerationReplayPageInputSchema,
  type QueryConversationGenerationRunsByAgentInput,
  QueryConversationGenerationRunsByAgentInputSchema,
  QueryConversationMessageContentRangeInputSchema,
  QueryConversationMessageDetailInputSchema,
  QueryConversationMessageJournalPageSchema,
  QueryConversationMessagesPageInputSchema,
  type QueryHasGithubPrCapabilityInput,
  QueryHasGithubPrCapabilityInputSchema,
  type QueryHasGithubPrCapabilityOutput,
  QueryHasGithubPrCapabilityOutputSchema,
  QueryTaskMessageContentRangeInputSchema,
  QueryTaskMessageDetailInputSchema,
  QueryTaskMessageJournalPageSchema,
  QueryTaskMessagesPageInputSchema,
  type RespondAcpUserPromptInput,
  RespondAcpUserPromptInputSchema,
  RespondAcpUserPromptResponseSchema,
  type ResumeClosedExecutionInput,
  ResumeClosedExecutionInputSchema,
  StartConversationGenerationResponseSchema,
  type SubmitA2uiActionInput,
  SubmitA2uiActionInputSchema,
  SubmitA2uiActionResponseSchema,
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
    private readonly agents: AgentContract,
    private readonly prepareConversationContext: PrepareConversationContextUseCase,
    private readonly submitA2uiActionUseCase: SubmitA2uiActionUseCase,
    readonly _conversations: ConversationRepository,
    private readonly messages: MessagesRepository,
    @Optional() private readonly messageJournal?: MessageJournalReferenceService,
    @Optional() private readonly executionTargetResolver?: ExecutionTargetResolverService,
    @Optional() private readonly explorationRunner?: ExplorationRunnerService,
  ) {}

  @Query({
    input: z
      .object({
        projectId: UuidSchema.nullable().optional(),
        query: z.string().max(200).optional(),
      })
      .optional(),
    output: z.array(
      z.object({
        ref: ExecutionTargetRefSchema,
        kind: z.enum(['agent', 'harness-model', 'model']),
        mentionToken: z.string(),
        harnessLabel: z.string(),
        modelLabel: z.string(),
        displayLabel: z.string(),
        description: z.string().optional(),
      }),
    ),
  })
  async queryExecutionTargets(@Input() input?: { projectId?: string | null; query?: string }) {
    if (!this.executionTargetResolver) return [];
    return this.executionTargetResolver.listAvailableTargets(input?.projectId, input?.query);
  }

  @Query({ input: QueryConversationMessageJournalPageSchema, output: MessageJournalReferencePageSchema })
  queryConversationMessageJournalPage(@Input() input: z.infer<typeof QueryConversationMessageJournalPageSchema>) {
    if (!this.messageJournal) throw new NotFoundException('Message journal unavailable');
    return this.messageJournal.page(input);
  }

  @Query({ input: QueryTaskMessageJournalPageSchema, output: MessageJournalReferencePageSchema })
  queryTaskMessageJournalPage(@Input() input: z.infer<typeof QueryTaskMessageJournalPageSchema>) {
    if (!this.messageJournal) throw new NotFoundException('Message journal unavailable');
    return this.messageJournal.page(input);
  }

  @Query({ input: QueryTaskMessagesPageInputSchema, output: ConversationMessagesPageSchema })
  async queryTaskMessagesPage(@Input() input: z.infer<typeof QueryTaskMessagesPageInputSchema>) {
    const page = await this.messages.findHistoryPageByTaskId(input.taskId, input);
    return { ...page, messages: page.messages.map((message) => ({ ...message, authorId: message.actorUserId ?? null })) };
  }
  @Query({ input: QueryTaskMessageDetailInputSchema, output: ConversationMessageDetailSchema })
  async queryTaskMessageDetail(@Input() input: z.infer<typeof QueryTaskMessageDetailInputSchema>) {
    const message = await this.messages.findBoundedTaskDetail(input.taskId, input.messageId);
    return { ...message, authorId: message.actorUserId ?? null };
  }
  @Query({ input: QueryTaskMessageContentRangeInputSchema, output: ConversationMessageContentRangeSchema })
  async queryTaskMessageContentRange(@Input() input: z.infer<typeof QueryTaskMessageContentRangeInputSchema>) {
    return this.messages.getTaskStoredFieldRange(input.taskId, input.messageId, input.field, input.offset, input.limitBytes);
  }

  @Query({ input: QueryConversationMessageContentRangeInputSchema, output: ConversationMessageContentRangeSchema })
  async queryConversationMessageContentRange(@Input() input: z.infer<typeof QueryConversationMessageContentRangeInputSchema>) {
    await this._conversations.findConversationMetadataById(input.conversationId);
    return this.messages.getStoredFieldRange(input.conversationId, input.messageId, input.field, input.offset, input.limitBytes);
  }

  @Query({ input: QueryConversationMessagesPageInputSchema, output: ConversationMessagesPageSchema })
  async queryConversationMessagesPage(@Input() input: z.infer<typeof QueryConversationMessagesPageInputSchema>) {
    await this._conversations.findConversationMetadataById(input.conversationId);
    const page = await this.messages.findHistoryPageByConversationId(input.conversationId, input);
    return { ...page, messages: page.messages.map((message) => ({ ...message, authorId: message.actorUserId ?? null })) };
  }

  @Query({ input: QueryConversationMessageDetailInputSchema, output: ConversationMessageDetailSchema })
  async queryConversationMessageDetail(@Input() input: z.infer<typeof QueryConversationMessageDetailInputSchema>) {
    await this._conversations.findConversationMetadataById(input.conversationId);
    const message = await this.messages.findBoundedDetail(input.conversationId, input.messageId);
    if (message.conversationId !== input.conversationId) throw new NotFoundException('MESSAGE_NOT_IN_CONVERSATION');
    return { ...message, authorId: message.actorUserId ?? null };
  }

  @Query({
    input: z.object({ agentId: z.string().uuid(), projectId: z.string().uuid().optional() }),
    output: z.object({
      status: z.enum(['configured', 'unavailable']),
      source: z.literal('configuration'),
      checkedAt: z.number(),
      tested: z.literal(false),
      resources: z.array(
        z.object({
          id: z.string(),
          kind: z.enum(['model', 'acp']),
          status: z.enum(['configured', 'template']),
          reason: z.enum(['command-missing', 'credential-missing', 'endpoint-missing', 'model-missing', 'router-invalid']).optional(),
        }),
      ),
    }),
  })
  async queryExecutorReadiness(@Input() data: { agentId: string; projectId?: string }) {
    try {
      const agent = await this.agents.queryAgentById(data.agentId);
      assertAgentProjectScope(agent, data.projectId);
      if (isSystemOneCognitiveKind(agent)) {
        const entries = resolveAgentExecutionEntries(agent);
        if (entries.length > 0) {
          const first = entries[0];
          if (first.type !== 'model' || first.entity.interactionKind !== 'choice') {
            return { status: 'unavailable' as const, source: 'configuration' as const, checkedAt: Date.now(), tested: false as const, resources: [] };
          }
          return diagnoseExecutor(agent);
        }
        const resolved = await this.explorationRunner?.canResolveDecisionModel({ projectId: data.projectId ?? agent.scopeProjectId ?? null });
        if (!resolved) {
          return { status: 'unavailable' as const, source: 'configuration' as const, checkedAt: Date.now(), tested: false as const, resources: [] };
        }
        return {
          status: 'configured' as const,
          source: 'configuration' as const,
          checkedAt: Date.now(),
          tested: false as const,
          resources: [{ id: resolved.id, kind: 'model' as const, status: 'configured' as const }],
        };
      }
      return diagnoseExecutor(agent);
    } catch (error) {
      this.logger.warn(`executor readiness unavailable agentId=${data.agentId}: ${error instanceof Error ? error.message : String(error)}`);
      return { status: 'unavailable' as const, source: 'configuration' as const, checkedAt: Date.now(), tested: false as const, resources: [] };
    }
  }

  @Mutation({
    input: SubscriptionConversationStreamInput,
    output: StartConversationGenerationResponseSchema,
  })
  async startConversationGeneration(@Input() data: ConversationStreamInput) {
    this.logger.debug(`input=${JSON.stringify({ ...data, userPrompt: `[${data.userPrompt.length} chars]` })}`);
    if (!data.agentId) {
      throw new BadRequestException('agentId is required to start an assistant reply');
    }
    // Existing conversations own their project context even if the renderer is still loading it.
    const conversation = data.conversationId ? await this._conversations.findConversationMetadataById(data.conversationId) : null;
    if (conversation && data.projectId !== undefined && conversation.projectId !== data.projectId)
      throw new BadRequestException('Conversation project conflicts with the requested project');
    const projectId = data.projectId ?? conversation?.projectId ?? undefined;
    // Re-resolve at the dispatch boundary; catalog readiness may have gone stale.
    const diagnostic = await this.queryExecutorReadiness({ agentId: data.agentId, projectId });
    if (diagnostic.status === 'unavailable')
      throw new BadRequestException({
        code: 'EXECUTOR_UNAVAILABLE',
        message: 'No usable executor is configured. Open AI providers or ACP connections, configure a backend, and retry. Your draft is preserved.',
      });
    const attachments = (data.attachments ?? []).flatMap((attachment) => {
      if (!attachment.path) return [];
      return [{ path: attachment.path }];
    });
    const uploadedAttachmentParts = (data.attachments ?? []).filter((attachment) => !attachment.path).map(toUploadedAttachmentPart);
    const run = await this.conversationGenerationRuns.start({
      ...data,
      agentId: data.agentId,
      projectId,
      attachments,
      uploadedAttachmentParts,
    });
    this.logger.debug(`completed runId=${run.runId}`);
    return run;
  }

  @Mutation({
    input: ContinueConversationGenerationInputSchema,
    output: StartConversationGenerationResponseSchema,
  })
  async continueConversationGeneration(@Input() data: ContinueConversationGenerationInput) {
    this.logger.debug(`input=${JSON.stringify({ conversationId: data.conversationId, agentId: data.agentId, projectId: data.projectId })}`);
    const conversation = await this._conversations.findConversationMetadataById(data.conversationId);
    if (data.projectId !== undefined && conversation.projectId !== data.projectId) {
      throw new BadRequestException('Conversation project conflicts with the requested project');
    }
    const agentId = data.agentId ?? (conversation.targetId as import('@/server/shared/types/uuid').UUID | null) ?? undefined;
    if (!agentId) {
      throw new BadRequestException('agentId is required to continue an assistant reply');
    }
    const projectId = data.projectId ?? conversation.projectId ?? undefined;
    const diagnostic = await this.queryExecutorReadiness({ agentId, projectId });
    if (diagnostic.status === 'unavailable') {
      throw new BadRequestException({
        code: 'EXECUTOR_UNAVAILABLE',
        message: 'No usable executor is configured. Open AI providers or ACP connections, configure a backend, and retry. Your draft is preserved.',
      });
    }
    const run = await this.conversationGenerationRuns.continueGeneration({
      ...data,
      agentId,
      projectId,
    });
    this.logger.debug(`completed continue runId=${run.runId}`);
    return run;
  }

  @Query({ output: GenerationResourceDiagnosticsSchema })
  queryGenerationResourceDiagnostics() {
    return this.conversationGenerationRuns.resourceDiagnostics();
  }

  @Query({ input: QueryConversationClosedExecutionDetailsSchema, output: ConversationClosedExecutionDetailsSchema })
  queryConversationClosedExecutionDetails(@Input() input: { conversationId: string; runId: string; offset?: number; sourceVersion?: string }) {
    return this.conversationGenerationRuns.queryClosedDetails(input);
  }

  @Query({ input: QueryConversationGenerationReplayPageInputSchema, output: ConversationGenerationReplayPageSchema })
  queryConversationGenerationReplayPage(
    @Input() input: {
      conversationId: import('@/server/shared/types/uuid').UUID;
      runId: import('@/server/shared/types/uuid').UUID;
      executionId?: string;
      afterSequence?: number;
      afterPartIndex?: number;
    },
  ) {
    return this.conversationGenerationRuns.readReplayPage(input);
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

  @Mutation({
    input: SubmitA2uiActionInputSchema,
    output: SubmitA2uiActionResponseSchema,
  })
  submitA2uiAction(@Input() data: SubmitA2uiActionInput) {
    return this.submitA2uiActionUseCase.execute(data);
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
    output: z.object({
      status: z.enum(['no_op', 'completed']),
      strategy: z.enum(['llm', 'fallback', 'hook']).nullable(),
      checkpoint: ConversationContextCheckpointSchema.nullable(),
    }),
  })
  async compactConversationContextNow(@Input() data: CompactConversationContextInput) {
    const conversation = await this._conversations.findConversationMetadataById(data.conversationId);
    if (!conversation.targetId) throw new BadRequestException('Conversation has no agent configured');
    const agent = await this.agents.queryAgentById(conversation.targetId);
    if (isSystemOneCognitiveKind(agent)) {
      return { status: 'no_op' as const, strategy: null, checkpoint: null };
    }
    const executionEntries = resolveAgentExecutionEntries(agent);
    const backend = executionEntries[0]?.type === 'acp' ? 'acp' : 'model';
    const firstModelEntry = executionEntries.find((entry) => entry.type === 'model');
    const resolvedModel = (agent.model ?? (firstModelEntry && 'model' in firstModelEntry ? firstModelEntry.model : undefined)) as
      | Parameters<typeof this.prepareConversationContext.compactNowResult>[0]['model']
      | undefined;
    const outcome = await this.prepareConversationContext.compactNowResult({
      conversationId: data.conversationId,
      backend,
      model: resolvedModel,
      projectId: conversation.projectId,
      focusInstruction: data.focusInstruction,
      agentId: agent.id,
    });
    const { checkpoint } = outcome;
    if (!checkpoint?.summary) return { status: outcome.status, strategy: outcome.strategy, checkpoint: null };
    const sourceMessageIds = checkpoint.sourceReferences.flatMap((reference) => (reference.startsWith('message:') ? [reference.slice('message:'.length)] : []));
    const result: ConversationContextCheckpoint = {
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
    return { status: outcome.status, strategy: outcome.strategy, checkpoint: result };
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
      fromPartIndex: data.fromPartIndex,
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
