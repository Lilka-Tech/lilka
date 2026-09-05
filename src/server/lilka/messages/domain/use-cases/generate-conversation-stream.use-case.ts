import { randomUUID } from 'node:crypto';
import { Injectable, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { ContextCheckpointEntity } from '@/server/lilka/execution-traces/domain/entities/context-checkpoint.entity';
import type { ExecutionModelCallEntity } from '@/server/lilka/execution-traces/domain/entities/execution-model-call.entity';
import { ContextCheckpointService } from '@/server/lilka/execution-traces/domain/services/context-checkpoint.service';
import { ExecutionJournalService } from '@/server/lilka/execution-traces/domain/services/execution-journal.service';
import { ExecutionTraceService } from '@/server/lilka/execution-traces/domain/services/execution-trace.service';
import { JournalPartBuffer } from '@/server/lilka/execution-traces/domain/services/journal-part-buffer';
import { HarnessCheckpointService } from '@/server/lilka/harness/domain/services/harness-checkpoint.service';
import { renderMemoryContextBundle } from '@/server/lilka/memories/domain/services/memory-context.types';
import { resolvePrivateMemoryPrincipal } from '@/server/lilka/memories/domain/services/private-memory-principal';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { IdleTimerRegistryContract } from '@/server/lilka/triggers/domain/contracts/idle-timer-registry.contract';
import { FireEventTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/fire-event-trigger.use-case';
import { WorktreeService } from '@/server/lilka/worktrees/domain/services/worktree.service';
import { resolveAgentExecutionEntries } from '../services/agent-execution-sequence';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { LanguageModelUsageHelper } from '@/server/shared/helpers/language-model-usage.helper';
import type { ResolvedExecutionEntry } from '@/server/shared/types/execution-sequence';
import type {
  AssistantGenerationResult,
  ConversationContextCheckpoint,
  LocalAttachmentRef,
  MessageStreamChunk,
  ParsedUserPrompt,
  StoredStreamPart,
  WorkspaceContext,
} from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import type { AcpPermittedMcp } from '../contracts/acp-stream.port';
import { AcpStreamPort } from '../contracts/acp-stream.port';
import { AgentContract } from '../contracts/agent.contract';
import { AiContract } from '../contracts/ai.contract';
import { ConversationContract } from '../contracts/conversation.contract';
import { KnowledgeContextContract } from '../contracts/knowledge-context.contract';
import { MemoryContextContract } from '../contracts/memory-context.contract';
import { UserSettingsContract } from '../contracts/user-settings.contract';
import { MessagesRepository } from '../repositories/messages.repository';
import { AcpWarmSessionService } from '../services/acp-warm-session.service';
import { AcpUserPromptCoordinator } from '../services/acp-user-prompt-coordinator.service';
import { AgentCapabilityResolverService } from '../services/agent-capability-resolver.service';
import { AssistantStreamCollectorService } from '../services/assistant-stream-collector.service';
import { resolveEffectiveContextWindow } from '../services/context-window-policy';
import { LocalAttachmentResolverService } from '../services/local-attachment-resolver.service';
import { PromptDirectiveResolverService } from '../services/prompt-directive-resolver.service';
import { StreamIdleTimeoutError, withStreamIdleTimeout } from '../services/stream-idle-timeout';
import { UserPromptParserService } from '../services/user-prompt-parser.service';
import { PrepareConversationContextUseCase } from './prepare-conversation-context.use-case';

@Injectable()
export class GenerateConversationStreamUseCase {
  constructor(
    private readonly userPromptParser: UserPromptParserService,
    private readonly aiContract: AiContract,
    private readonly acpStream: AcpStreamPort,
    private readonly userSettingsService: UserSettingsContract,
    private readonly messagesRepository: MessagesRepository,
    private readonly agentService: AgentContract,
    private readonly conversationService: ConversationContract,
    private readonly promptDirectiveResolver: PromptDirectiveResolverService,
    private readonly localAttachmentResolver: LocalAttachmentResolverService,
    private readonly streamCollector: AssistantStreamCollectorService,
    private readonly prepareConversationContext: PrepareConversationContextUseCase,
    private readonly memoryContext: MemoryContextContract,
    private readonly moduleRef: ModuleRef,
    private readonly capabilityResolver: AgentCapabilityResolverService,
    private readonly acpWarmSession: AcpWarmSessionService,
    private readonly acpUserPromptCoordinator: AcpUserPromptCoordinator,
    @InjectPinoLogger(GenerateConversationStreamUseCase.name)
    private readonly logger: PinoLogger,
    @Optional() private readonly worktrees?: WorktreeService,
    @Optional() private readonly executionTraces?: ExecutionTraceService,
    @Optional() private readonly executionJournal?: ExecutionJournalService,
    @Optional() private readonly knowledgeContext?: KnowledgeContextContract,
    @Optional() private readonly contextCheckpoints?: ContextCheckpointService,
  ) {}

  async *execute(input: {
    conversationId?: UUID;
    userPrompt: string;
    agentId: UUID;
    title?: string;
    kind?: ConversationKind;
    surface?: ConversationSurface;
    projectId?: UUID;
    attachments?: LocalAttachmentRef[];
    uploadedAttachmentParts?: ParsedUserPrompt[];
    context?: WorkspaceContext;
    abortSignal?: AbortSignal;
    warmSessionId?: UUID;
    accountUserId?: UUID;
    generationRunId?: UUID;
  }): AsyncGenerator<MessageStreamChunk, string, unknown> {
    this.logger.info(
      `Generating conversation message stream: ${JSON.stringify({
        conversationId: input.conversationId,
        agentId: input.agentId,
        promptLength: input.userPrompt.length,
        attachments: input.attachments?.length ?? 0,
        hasContext: Boolean(input.context),
      })}`,
    );

    let resultStream: AsyncGenerator<MessageStreamChunk, AssistantGenerationResult | undefined, unknown> | undefined;
    let resolvedConversationId: UUID | null = null;
    let partialText = '';
    const partialStreamParts: StoredStreamPart[] = [];
    const fallbackEvents: Array<{ from: string; to: string; providerType: 'model' | 'acp'; reason: string }> = [];
    const journalState: { call: ExecutionModelCallEntity | null; buffer: JournalPartBuffer | null } = { call: null, buffer: null };
    let assistantPersisted = false;
    /** Tracks the model entity that was actually used for cost calculation (ISSUE 1). */
    let usedModelEntity: ModelEntity | null | undefined;
    let completedGeneration: AssistantGenerationResult | undefined;

    const agent = await this.agentService.queryAgentById(input.agentId);
    this.logger.info(
      `Loaded agent for conversation message stream: ${JSON.stringify({ conversationId: input.conversationId, agentId: input.agentId, model: agent.model?.name })}`,
    );

    const conversationId = await this.resolveConversationId({ ...input, targetName: agent.name });
    resolvedConversationId = conversationId;
    if (!input.conversationId) {
      yield { type: 'conversation-created', conversationId };
    }
    const conversation = await this.conversationService.touch(conversationId);
    const projectId = conversation.projectId ?? input.projectId;
    const generationRunId: UUID = input.generationRunId ?? (randomUUID() as UUID);
    const workspacePath = conversation.workspaceSelection
      ? await this.worktrees?.resolveExecutionPath('conversation', conversationId, conversation.workspaceSelection)
      : null;
    if (projectId && conversation.kind !== ConversationKind.AGENCY && !workspacePath) {
      throw new Error('Escolha um checkout ou worktree para esta conversa antes de executar o agente.');
    }
    const effectiveContext = workspacePath ? { ...input.context, currentPath: workspacePath } : input.context;

    // Reset idle timers on every chat message (not agency/task executions)
    if (conversation.kind !== ConversationKind.AGENCY) {
      this.resetIdleTimers();
    }

    const [resolvedPrompt, attachmentParts, userSettings] = await Promise.all([
      this.promptDirectiveResolver.resolve(input.userPrompt, (conversation.projectId ?? input.projectId) as UUID | null | undefined),
      this.localAttachmentResolver.resolve(input.attachments ?? [], agent.model),
      this.userSettingsService.getOrCreateDefault(),
    ]);
    const activeAccountId = input.accountUserId ?? userSettings.activeAccountId ?? null;
    const privateMemoryPrincipal = input.accountUserId ?? resolvePrivateMemoryPrincipal(userSettings);

    const parsedPrompt: ParsedUserPrompt[] = [
      ...this.userPromptParser.parse(resolvedPrompt.prompt),
      ...resolvedPrompt.parts,
      ...attachmentParts,
      ...(input.uploadedAttachmentParts ?? []),
    ];
    let acpPromptPartsPromise: Promise<ParsedUserPrompt[]> | null = null;
    const resolveAcpPrompt = async (): Promise<string> => {
      if (!agent.model?.inputModalities?.includes('audio') || !input.attachments?.length) return this.toAcpUserPrompt(parsedPrompt);
      acpPromptPartsPromise ??= this.localAttachmentResolver
        .resolve(input.attachments, null)
        .then((fallbackAttachments) => [
          ...this.userPromptParser.parse(resolvedPrompt.prompt),
          ...resolvedPrompt.parts,
          ...fallbackAttachments,
          ...(input.uploadedAttachmentParts ?? []),
        ]);
      return this.toAcpUserPrompt(await acpPromptPartsPromise);
    };

    this.logger.info(
      `Prepared conversation prompt: ${JSON.stringify({
        conversationId,
        parts: parsedPrompt.length,
        directiveParts: resolvedPrompt.parts.length,
        attachmentParts: attachmentParts.length + (input.uploadedAttachmentParts?.length ?? 0),
      })}`,
    );

    const systemPrompt = agent.systemPrompt ?? undefined;

    const [loadedConversationHistory, activeContextHistory] = await Promise.all([
      this.messagesRepository.findHistoryByConversationId(conversationId),
      this.messagesRepository.findContextHistoryByConversationId(conversationId),
    ]);
    const executionSequence = resolveAgentExecutionEntries(agent);
    let history = activeContextHistory;
    let executionContextHistory = activeContextHistory;
    let conversationContext: string | undefined;

    // Memory context is built for every agent, regardless of backend type.
    const activeProjectId = conversation.projectId ?? input.projectId ?? null;
    const [memoryContext, linkedKnowledgeContext] = await Promise.all([
      this.memoryContext.buildContext({
        userProfileId: privateMemoryPrincipal,
        projectId: activeProjectId,
        conversationId,
        query: input.userPrompt,
      }),
      this.knowledgeContext?.buildContext({ agentId: input.agentId, projectId: activeProjectId, query: input.userPrompt }) ?? Promise.resolve(''),
    ]);
    const userMessage = await this.messagesRepository.createUserConversationMessage(
      conversationId,
      parsedPrompt,
      activeAccountId as UUID | null,
      generationRunId,
    );
    const conversationTrace = projectId ? await this.executionTraces?.ensureConversationTrace({ projectId, conversationId, generationRunId }) : null;
    const startJournalAttempt = async (backendAttempt: number, providerKind: string, modelId?: string | null) => {
      if (!conversationTrace || !this.executionJournal) return null;
      const call = await this.executionJournal.startModelCall({
        executionId: conversationTrace.id,
        idempotencyKey: `conversation:${conversationId}:run:${generationRunId}:backend:${backendAttempt}`,
        backendAttempt,
        providerKind,
        modelId: modelId ?? null,
        phase: backendAttempt === 1 ? 'initial' : 'retry',
      });
      journalState.call = await this.executionJournal.getModelCall(call.id);
      journalState.buffer = new JournalPartBuffer(this.executionJournal, conversationTrace.id, call.id);
      return journalState.call;
    };
    if (conversationTrace) {
      await this.executionTraces?.appendExecutionEvent(conversationTrace.id, {
        type: 'message.accepted',
        source: 'conversation',
        messageId: userMessage.id,
        idempotencyKey: `message:${userMessage.id}:accepted`,
        occurredAt: userMessage.acceptedAt ?? userMessage.createdAt,
        payload: { conversationId, role: userMessage.role },
      });
      await this.executionTraces?.appendExecutionEvent(conversationTrace.id, {
        type: 'message.persisted',
        source: 'conversation',
        messageId: userMessage.id,
        idempotencyKey: `message:${userMessage.id}:persisted`,
        occurredAt: userMessage.persistedAt ?? userMessage.createdAt,
        payload: { conversationId, role: userMessage.role },
      });
    }
    this.logger.info(
      `Loaded conversation history: ${JSON.stringify({
        conversationId,
        messages: loadedConversationHistory.length,
        activeContextMessages: activeContextHistory.length,
        boundedMessages: history.length,
        contextStrategy: agent.contextStrategy,
        hasConversationContext: Boolean(conversationContext),
      })}`,
    );

    try {
      if (executionSequence.length === 0) {
        throw new Error(`Agent ${agent.id} has no execution backend configured`);
      }

      const { skills } = await this.capabilityResolver.resolve(input.agentId, conversation.projectId ?? input.projectId);
      let lastError: unknown;
      let warmConnection: ReturnType<AcpWarmSessionService['acquire']> | undefined;

      if (input.warmSessionId && executionSequence[0].type === 'acp') {
        try {
          warmConnection = this.acpWarmSession.acquire(input.warmSessionId);
        } catch (error) {
          this.logger.warn(`ACP warm session unavailable, falling back to ephemeral spawn: ${this.errorMessage(error)}`);
        }
      }

      try {
        for (const [index, entry] of executionSequence.entries()) {
            // Reset partial state from any previous failed iteration (ISSUE 8)
            partialText = '';
            partialStreamParts.length = 0;

            const nextEntry = index < executionSequence.length - 1 ? executionSequence[index + 1] : undefined;
            const entryName = this.getExecutionEntryName(entry);
            const attemptController = new AbortController();
            const attemptSignal = input.abortSignal ? AbortSignal.any([input.abortSignal, attemptController.signal]) : attemptController.signal;
            let attemptUsedTool = false;

            try {
              await startJournalAttempt(index + 1, entry.type, entry.type === 'model' ? entry.entity.id : entry.entity.name);

              if (entry.type === 'acp') {
                const backendContext = await this.prepareConversationContext.execute({
                  conversationId,
                  strategy: agent.contextStrategy,
                  history: executionContextHistory,
                  durableHistory: loadedConversationHistory,
                  currentPrompt: parsedPrompt,
                  backend: 'acp',
                  contextOverhead: [renderMemoryContextBundle(memoryContext)],
                  projectId: conversation.projectId ?? input.projectId,
                  traceId: conversationTrace?.id,
                });
                executionContextHistory = backendContext.history;
                if (backendContext.checkpointCreated && backendContext.checkpoint) {
                  yield { type: 'context-compacted', checkpoint: this.toContextCheckpointEvent(backendContext.checkpoint) };
                }
                if (backendContext.checkpoint && journalState.call && this.contextCheckpoints) {
                  await this.contextCheckpoints.linkResumeModelCall(backendContext.checkpoint.id, journalState.call.id);
                }
                await this.markJournalCallSent(journalState);
                resultStream = this.acpStream.generateStream({
                  agent,
                  history: backendContext.history,
                  userPrompt: await resolveAcpPrompt(),
                  workspaceCwd: effectiveContext?.currentPath,
                  projectId: conversation.projectId ?? input.projectId,
                  abortSignal: attemptSignal,
                  skills,
                  permittedMcps: this.resolvePermittedMcps(agent),
                  memoryContext,
                  knowledgeContext: linkedKnowledgeContext,
                  conversationContext: backendContext.conversationContext,
                  contextWindowCapTokens: userSettings.contextWindowCapTokens,
                  conversationId,
                  acpCommand: entry.entity.command,
                  acpArgs: entry.entity.args?.length ? JSON.stringify(entry.entity.args) : null,
                  acpEnv: entry.entity.envData ? JSON.stringify(entry.entity.envData) : null,
                  connection: index === 0 ? warmConnection : undefined,
                  keepAlive: index === 0 && Boolean(warmConnection),
                  generationRunId,
                  onContextReady: (contextSnapshot) =>
                    this.captureConversationTraceContext(
                      conversationTrace?.id,
                      contextSnapshot,
                      { ...input, context: effectiveContext },
                      memoryContext,
                      linkedKnowledgeContext,
                    ),
                });
              } else {
                const backendContext = await this.prepareConversationContext.execute({
                  conversationId,
                  strategy: agent.contextStrategy,
                  history: executionContextHistory,
                  durableHistory: loadedConversationHistory,
                  currentPrompt: parsedPrompt,
                  backend: 'model',
                  model: this.withContextWindowCap(entry.entity, userSettings.contextWindowCapTokens),
                  contextOverhead: [renderMemoryContextBundle(memoryContext)],
                  projectId: conversation.projectId ?? input.projectId,
                  traceId: conversationTrace?.id,
                });
                executionContextHistory = backendContext.history;
                if (backendContext.checkpointCreated && backendContext.checkpoint) {
                  yield { type: 'context-compacted', checkpoint: this.toContextCheckpointEvent(backendContext.checkpoint) };
                }
                if (backendContext.checkpoint && journalState.call && this.contextCheckpoints) {
                  await this.contextCheckpoints.linkResumeModelCall(backendContext.checkpoint.id, journalState.call.id);
                }
                // For the unified sequence, disable internal model fallback (fallbackModels=[])
                // since the unified sequence is the single source of fallback order.
                resultStream = this.aiContract.generateStream({
                  agent: { ...agent, systemPrompt, fallbackModels: [] },
                  userSettings,
                  parsedPrompt,
                  history: backendContext.history,
                  model: entry.entity,
                  context: effectiveContext,
                  memoryContext,
                  knowledgeContext: linkedKnowledgeContext,
                  conversationContext: backendContext.conversationContext,
                  projectId: conversation.projectId ?? input.projectId,
                  abortSignal: attemptSignal,
                  modelCallId: journalState.call?.id,
                  onProviderRequest: () => this.markJournalCallSent(journalState),
                  conversationId,
                  agentId: input.agentId,
                  onContextReady: (contextSnapshot) =>
                    this.captureConversationTraceContext(
                      conversationTrace?.id,
                      contextSnapshot,
                      { ...input, context: effectiveContext },
                      memoryContext,
                      linkedKnowledgeContext,
                    ),
                });
              }

              const guardedStream = withStreamIdleTimeout(resultStream as AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown>, {
                backend: entryName,
                timeoutMs: userSettings.defaultTimeout,
                onTimeout: () => attemptController.abort(),
                isPaused: () => this.acpUserPromptCoordinator.hasPending(generationRunId),
              });
              completedGeneration = yield* this.streamCollector.forward(
                guardedStream,
                async (chunk) => {
                  await journalState.buffer?.append(chunk);
                  if (chunk.type === 'tool-call' || chunk.type === 'tool-result' || chunk.type === 'tool-error') attemptUsedTool = true;
                  if (this.shouldTrackPartialStreamPart(chunk)) {
                    partialStreamParts.push(chunk as StoredStreamPart);
                  }
                },
                (text) => {
                  partialText += text;
                },
              );
              usedModelEntity = entry.type === 'model' ? entry.entity : null;
              break;
            } catch (error) {
              lastError = error;
              await journalState.buffer?.flush();
              if (journalState.call) await this.executionJournal?.closeModelCall(journalState.call.id, 'failed', { error, backendAttempt: index + 1 });
              if (error instanceof StreamIdleTimeoutError && conversationTrace) {
                await this.executionTraces?.appendExecutionEvent(conversationTrace.id, {
                  type: 'model.stream.idle_timeout',
                  source: 'model',
                  modelCallId: journalState.call?.id ?? null,
                  idempotencyKey: `model-idle-timeout:${generationRunId}:${index + 1}`,
                  payload: {
                    backend: error.backend,
                    timeoutMs: error.timeoutMs,
                    phase: error.phase,
                    lastEventAt: error.lastEventAt?.toISOString() ?? null,
                  },
                });
              }

              // Invalidate warm session on first ACP failure
              if (index === 0 && input.warmSessionId && warmConnection) {
                this.acpWarmSession.invalidate(input.warmSessionId, this.errorMessage(error));
                warmConnection = undefined;
              }

              // Check if we can retry with the next entry
              const canRetry =
                !attemptUsedTool &&
                !input.abortSignal?.aborted &&
                !this.isAbortError(error) &&
                nextEntry !== undefined &&
                this.isRetryableError(error, entry.type);
              if (canRetry && nextEntry) {
                const fallbackEvent = {
                  type: 'provider-fallback' as const,
                  from: entryName,
                  to: this.getExecutionEntryName(nextEntry),
                  providerType: nextEntry.type,
                  reason: this.errorMessage(error),
                };
                fallbackEvents.push(fallbackEvent);
                if (conversationTrace) {
                  await this.executionTraces?.appendExecutionEvent(conversationTrace.id, {
                    type: 'model.fallback',
                    source: 'model',
                    modelCallId: journalState.call?.id ?? null,
                    idempotencyKey: `model-fallback:${generationRunId}:${index + 1}`,
                    payload: fallbackEvent,
                  });
                }
                this.logger.warn(
                  `[stream:unified-fallback] agent="${agent.name}" failedBackend="${entryName}" (${entry.type}) nextBackend="${fallbackEvent.to}" reason="${fallbackEvent.reason}"`,
                );
                yield fallbackEvent;
                continue;
              }

              if (attemptUsedTool && nextEntry && this.isRetryableError(error, entry.type)) {
                throw new Error(`Fallback bloqueado porque uma ferramenta já foi executada: ${this.errorMessage(error)}`);
              }

              throw error;
            }
          }

      } finally {
        if (input.warmSessionId && warmConnection) {
          this.acpWarmSession.releaseAcquire(input.warmSessionId);
        }
      }

      const generation = this.resolvePersistedGeneration(completedGeneration, partialText, partialStreamParts);
      if (!generation) {
        throw lastError instanceof Error ? lastError : new Error(`All execution backends failed for agent ${agent.id}`);
      }
      if (fallbackEvents.length > 0) {
        generation.providerMetadata = { ...(generation.providerMetadata ?? {}), fallbackEvents };
      }
      await journalState.buffer?.flush();

      // Use the model that actually ran for cost calculation, falling back to agent.model for legacy path
      const costModel = usedModelEntity ?? agent.model;
      if (generation.usage && costModel) {
        const cost = LanguageModelUsageHelper.calculateCost({
          billingMode: costModel.provider?.billingMode,
          inputTokens: generation.usage.inputTokens,
          outputTokens: generation.usage.outputTokens,
          totalTokens: generation.usage.totalTokens,
          promptTokens: generation.usage.promptTokens,
          completionTokens: generation.usage.completionTokens,
          cachedInputTokens: generation.usage.cachedInputTokens,
          pricePerMTokensIn: costModel.pricePerMTokensIn,
          pricePerMTokensOut: costModel.pricePerMTokensOut,
          pricePerMTokensCachedIn: costModel.pricePerMTokensCachedIn,
        });
        generation.usage.costStatus = cost.status;
        generation.usage.costUsd = cost.amountUsd ?? undefined;
        generation.usage.contextWindow = costModel.contextWindow ?? undefined;
        generation.usage.effectiveContextWindow = resolveEffectiveContextWindow(costModel.contextWindow, userSettings.contextWindowCapTokens) ?? undefined;
      }

      const assistantMessage = await this.messagesRepository.createAssistantConversationMessage(conversationId, generation, activeAccountId as UUID | null);
      if (journalState.call) {
        await this.executionJournal?.correlateMessage(journalState.call.id, assistantMessage.id);
        await this.executionJournal?.closeModelCall(journalState.call.id, 'completed', { finishReason: generation.finishReason, usage: generation.usage });
        const persistedCall = await this.executionJournal?.getModelCall(journalState.call.id);
        await this.messagesRepository.updateMessage(assistantMessage.id, {
          executionId: conversationTrace?.id,
          modelCallId: journalState.call.id,
          generationRunId,
          generationStartedAt: persistedCall?.sentAt ?? journalState.call.preparedAt,
        });
      }
      if (conversationTrace) {
        await this.executionTraces?.appendExecutionEvent(conversationTrace.id, {
          type: 'message.persisted',
          source: 'conversation',
          messageId: assistantMessage.id,
          idempotencyKey: `message:${assistantMessage.id}:persisted`,
          occurredAt: assistantMessage.persistedAt ?? new Date(),
          payload: { conversationId, role: assistantMessage.role, partCount: generation.streamParts.length },
        });
      }
      assistantPersisted = true;
      if (conversationTrace) await this.executionTraces?.closeExecution(conversationTrace.id, 'completed');

      this.fireAgentResponseCompleteTriggers(conversationId, conversation.projectId ?? input.projectId);
      if (conversation.kind !== ConversationKind.AGENCY) {
        this.resetIdleTimers();
      }

      await this.conversationService.touch(conversationId);
      const checkpointProjectId = conversation.projectId ?? input.projectId;
      if (checkpointProjectId)
        void this.moduleRef.get(HarnessCheckpointService, { strict: false }).conversationCompleted({
          projectId: checkpointProjectId,
          conversationId,
          messages: [userMessage, assistantMessage],
          occurredAt: assistantMessage.persistedAt ?? new Date(),
        });

      // Conversation titles are maintained by triggered agents. Keep memory
      // extraction independent from that optional automation.
      this.logger.info(
        `Generated conversation message stream: ${JSON.stringify({
          conversationId,
          textLength: generation.text.length,
          streamParts: generation.streamParts.length,
        })}`,
      );

      return generation.text;
    } catch (error) {
      if (journalState.call) await this.executionJournal?.closeModelCall(journalState.call.id, 'failed', { error }).catch(() => undefined);
      if (conversationTrace) {
        await this.executionTraces
          ?.appendExecutionEvent(conversationTrace.id, {
            type: 'generation.interrupted',
            source: 'system',
            modelCallId: journalState.call?.id ?? null,
            idempotencyKey: `generation-interrupted:${generationRunId}`,
            payload: {
              code: this.interruptionCode(error),
              message: this.errorMessage(error),
              canResend: true,
            },
          })
          .catch(() => undefined);
        await this.executionTraces?.closeExecution(conversationTrace.id, 'failed', { error }).catch(() => undefined);
      }
      const interruptedGeneration = this.resolvePersistedGeneration(undefined, partialText, partialStreamParts);
      if (!assistantPersisted && resolvedConversationId && interruptedGeneration) {
        const failedMessage = await this.messagesRepository.createAssistantConversationMessage(
          resolvedConversationId,
          interruptedGeneration,
          activeAccountId as UUID | null,
        );
        await this.messagesRepository.updateMessage(failedMessage.id, {
          lifecycleStatus: this.isAbortError(error) ? 'cancelled' : 'failed',
          ...(this.isAbortError(error) ? {} : { failedAt: new Date(), completedAt: null }),
          executionId: conversationTrace?.id ?? null,
          modelCallId: journalState.call?.id ?? null,
          generationRunId,
        });
        await this.conversationService.touch(resolvedConversationId);
      }
      // Failed runs may still have changed files. Preserve that partial result in
      // the run-owned scope so Cowork never silently loses agent output.

      this.logger.error(
        `Failed to generate conversation message stream: ${JSON.stringify({ conversationId: input.conversationId, error: this.errorMessage(error) })}`,
      );

      throw error;
    } finally {
      if (resultStream?.return) {
        await resultStream.return(undefined as never);
      }
    }
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }

  private shouldTrackPartialStreamPart(chunk: MessageStreamChunk): boolean {
    return (
      chunk.type === 'text-delta' ||
      chunk.type === 'reasoning-delta' ||
      chunk.type === 'reasoning' ||
      chunk.type === 'tool-call' ||
      chunk.type === 'tool-result' ||
      chunk.type === 'tool-error' ||
      chunk.type === 'acp-user-prompt' ||
      chunk.type === 'acp-user-prompt-resolved'
    );
  }

  private filterPersistableStreamParts(parts: StoredStreamPart[]): StoredStreamPart[] {
    const ephemeral = new Set([
      'finish',
      'finish-step',
      'context-usage',
      'acp-commands',
      'provider-fallback',
      'generation-interrupted',
      'conversation-created',
      'context-compacted',
      'context-compaction-started',
      'context-compaction-completed',
      'context-compaction-failed',
      'error',
      'stream-event',
      'step-start',
      'step-done',
      'quality-gate-result',
    ]);
    return parts.filter((part) => !ephemeral.has(part.type));
  }

  private resolvePersistedGeneration(
    completed: AssistantGenerationResult | undefined,
    partialText: string,
    partialStreamParts: StoredStreamPart[],
  ): AssistantGenerationResult | undefined {
    const partialParts = this.mergeToolCallStreamParts(this.filterPersistableStreamParts(partialStreamParts));
    const completedParts = this.mergeToolCallStreamParts(this.filterPersistableStreamParts(completed?.streamParts ?? []));
    const text = completed?.text?.trim() ? completed.text : partialText;
    const streamParts = completedParts.length > 0 ? completedParts : partialParts;
    if (!text.trim() && streamParts.length === 0) return undefined;
    return {
      text,
      streamParts,
      usage: completed?.usage,
      finishReason: completed?.finishReason,
      providerMetadata: completed?.providerMetadata,
    };
  }

  private mergeToolCallStreamParts(parts: StoredStreamPart[]): StoredStreamPart[] {
    const bestById = new Map<string, StoredStreamPart>();
    for (const part of parts) {
      if (part.type !== 'tool-call' || !part.toolCallId) continue;
      const existing = bestById.get(part.toolCallId);
      if (!existing || this.toolInputScore(part.input) > this.toolInputScore((existing as { input?: unknown }).input)) {
        bestById.set(part.toolCallId, part);
      }
    }
    if (bestById.size === 0) return parts;

    const seen = new Set<string>();
    const merged: StoredStreamPart[] = [];
    for (const part of parts) {
      if (part.type === 'tool-call' && part.toolCallId) {
        if (seen.has(part.toolCallId)) continue;
        seen.add(part.toolCallId);
        merged.push(bestById.get(part.toolCallId) ?? part);
        continue;
      }
      merged.push(part);
    }
    return merged;
  }

  private toolInputScore(input: unknown): number {
    if (input === undefined || input === null) return 0;
    if (typeof input === 'string') {
      const normalized = input.trim();
      if (!normalized || normalized === '{}' || normalized === 'null') return 0;
      return normalized.length;
    }
    if (typeof input === 'object' && !Array.isArray(input)) {
      return Object.keys(input as Record<string, unknown>).length;
    }
    return 1;
  }

  private interruptionCode(error: unknown): 'stream_idle_timeout' | 'provider_connection_lost' | 'tool_side_effect_boundary' | 'fallback_exhausted' {
    if (error instanceof StreamIdleTimeoutError) return 'stream_idle_timeout';
    const message = this.errorMessage(error).toLowerCase();
    if (message.includes('ferramenta') && message.includes('fallback')) return 'tool_side_effect_boundary';
    if (message.includes('socket') || message.includes('connection') || message.includes('fetch failed')) return 'provider_connection_lost';
    return 'fallback_exhausted';
  }

  private async markJournalCallSent(journalState: { call: ExecutionModelCallEntity | null; buffer: JournalPartBuffer | null }): Promise<void> {
    if (!journalState.call || !this.executionJournal) return;
    await this.executionJournal.markModelCallSent(journalState.call.id);
    journalState.call = await this.executionJournal.getModelCall(journalState.call.id);
  }

  private toContextCheckpointEvent(checkpoint: ContextCheckpointEntity): ConversationContextCheckpoint {
    const backend = checkpoint.modelMetadata?.backend === 'acp' ? ('acp' as const) : ('model' as const);
    const sourceMessageIds = checkpoint.sourceReferences.flatMap((reference) => (reference.startsWith('message:') ? [reference.slice('message:'.length)] : []));
    return {
      id: checkpoint.id,
      version: checkpoint.version,
      summary: checkpoint.summary ?? '',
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

  private resolvePermittedMcps(agent: AgentEntity): AcpPermittedMcp[] {
    return (agent.toolCallPermissions ?? []).flatMap((permission) => {
      if (permission.kind !== ToolCallPermissionKind.MCP || !permission.mcp) return [];
      const mcp = permission.mcp;
      return [{ name: mcp.name, transport: mcp.transport, command: mcp.command, args: mcp.args, url: mcp.url, envData: mcp.envData }];
    });
  }

  private withContextWindowCap(model: ModelEntity, cap: number | null | undefined): ModelEntity {
    const effectiveContextWindow = resolveEffectiveContextWindow(model.contextWindow, cap);
    return effectiveContextWindow === model.contextWindow ? model : ({ ...model, contextWindow: effectiveContextWindow } as ModelEntity);
  }

  private isRetryableError(error: unknown, backendType: 'acp' | 'model'): boolean {
    if (error instanceof StreamIdleTimeoutError) return true;
    if (this.isAbortError(error)) return false;
    // A configured execution sequence is the user's explicit recovery policy.
    // Every backend failure advances to the next entry; cancellation remains
    // terminal, and the caller separately blocks retries after tool side effects.
    return backendType === 'model' || backendType === 'acp';
  }

  private isAbortError(error: unknown): boolean {
    if (error instanceof DOMException && error.name === 'AbortError') return true;
    if (!error || typeof error !== 'object') return false;
    const record = error as { name?: unknown; code?: unknown; cause?: unknown };
    return record.name === 'AbortError' || record.code === 'ABORT_ERR' || (record.cause !== error && this.isAbortError(record.cause));
  }

  private getExecutionEntryName(entry: ResolvedExecutionEntry): string {
    if (entry.type === 'acp') {
      return entry.entity.name ?? entry.entity.command ?? 'ACP';
    }
    const modelName = entry.entity.name ?? 'Model';
    return entry.entity.provider?.name ? `${entry.entity.provider.name} / ${modelName}` : modelName;
  }

  private toAcpUserPrompt(parts: ParsedUserPrompt[]): string {
    return parts
      .map((part) => {
        if (part.type === 'text') return part.text.trim();
        if (part.textPreview?.trim()) return part.textPreview.trim();
        return part.name || part.path ? `[Arquivo: ${part.name ?? part.path}]` : '';
      })
      .filter(Boolean)
      .join('\n\n');
  }

  private fireAgentResponseCompleteTriggers(conversationId: UUID, projectId?: UUID | null): void {
    if (!projectId) return;
    try {
      const fireEventTrigger = this.moduleRef.get(FireEventTriggerUseCase, { strict: false });
      const context = `Agent response completed for conversation ${conversationId}.`;
      fireEventTrigger.execute({ type: TriggerType.AGENT_RESPONSE_COMPLETE, projectId, context, source: { conversationId } }).catch(() => {});
      // Preserve the existing system event for persisted triggers and internal workflows.
      fireEventTrigger.execute({ type: TriggerType.CONVERSATION_END, projectId, context, source: { conversationId } }).catch(() => {});
    } catch (error) {
      this.logger.warn(`Agent response complete trigger unavailable: ${this.errorMessage(error)}`);
    }
  }

  private resetIdleTimers(): void {
    try {
      const idleTimerRegistry = this.moduleRef.get(IdleTimerRegistryContract, { strict: false });
      idleTimerRegistry.resetAll();
    } catch {
      // Idle timer registry not available — skip silently
    }
  }

  private async captureConversationTraceContext(
    traceId: string | undefined,
    contextSnapshot: Record<string, unknown>,
    input: { attachments?: LocalAttachmentRef[]; uploadedAttachmentParts?: ParsedUserPrompt[]; context?: WorkspaceContext },
    _memoryContext: import('@/server/lilka/memories/domain/services/memory-context.types').MemoryContextBundle,
    _knowledgeContext: string,
  ): Promise<void> {
    if (!traceId || !this.executionTraces) return;
    await this.executionTraces.captureConversationContext(traceId, {
      context: {
        ...contextSnapshot,
        requestMetadata: {
          ...((contextSnapshot.requestMetadata as Record<string, unknown> | undefined) ?? {}),
          ...(input.context ? { workspace: input.context } : {}),
          ...(input.attachments?.length || input.uploadedAttachmentParts?.length
            ? { attachments: [...(input.attachments ?? []), ...(input.uploadedAttachmentParts ?? [])] }
            : {}),
        },
      },
    });
  }

  private async resolveConversationId(input: {
    conversationId?: UUID;
    userPrompt: string;
    agentId: UUID;
    title?: string;
    kind?: ConversationKind;
    surface?: ConversationSurface;
    projectId?: UUID;
    targetName?: string | null;
  }): Promise<UUID> {
    if (input.conversationId) {
      await this.conversationService.queryById(input.conversationId);
      return input.conversationId;
    }

    const kind = input.kind ?? ConversationKind.AGENT;
    const conversation = await this.conversationService.create({
      title: input.title?.trim() || this.defaultTitle(input.userPrompt),
      kind,
      surface: input.surface ?? ConversationSurface.CHAT,
      targetId: kind === ConversationKind.AGENT ? input.agentId : undefined,
      targetName: input.targetName ?? null,
      projectId: input.projectId,
    });

    return conversation.id;
  }

  private defaultTitle(prompt: string): string {
    const normalized = prompt.trim().replace(/\s+/g, ' ');
    return normalized.length > 80 ? `${normalized.slice(0, 77)}...` : normalized || 'Nova conversa';
  }
}
