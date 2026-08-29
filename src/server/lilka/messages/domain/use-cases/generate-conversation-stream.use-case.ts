import { randomUUID } from 'node:crypto';
import { Injectable, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { getRepositoryToken } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { Repository } from 'typeorm';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { ChangeScopeEntity } from '@/server/lilka/change-scopes/domain/entities/change-scope.entity';
import { ChangeBaselineManifestRepository } from '@/server/lilka/change-scopes/domain/repositories/change-baseline-manifest.repository';
import { ChangeScopeService } from '@/server/lilka/change-scopes/domain/services/change-scope.service';
import { ChangeScopeRepository } from '@/server/lilka/change-scopes/domain/repositories/change-scope.repository';
import { ChangeScopeLiveTrackingService } from '@/server/lilka/change-scopes/domain/services/change-scope-live-tracking.service';
import { HashManifestService } from '@/server/lilka/change-scopes/domain/services/hash-manifest.service';
import type { ExecutionModelCallEntity } from '@/server/lilka/execution-traces/domain/entities/execution-model-call.entity';
import { ExecutionJournalService } from '@/server/lilka/execution-traces/domain/services/execution-journal.service';
import { ExecutionTraceService } from '@/server/lilka/execution-traces/domain/services/execution-trace.service';
import { HarnessCheckpointService } from '@/server/lilka/harness/domain/services/harness-checkpoint.service';
import { JournalPartBuffer } from '@/server/lilka/execution-traces/domain/services/journal-part-buffer';
import { ProjectMemoryExtractionCoordinatorService } from '@/server/lilka/memories/domain/services/project-memory-extraction-coordinator.service';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { TigRootService } from '@/server/lilka/tig/domain/services/tig-root.service';
import { TigSessionProvisioningService } from '@/server/lilka/tig/domain/services/tig-session-provisioning.service';
import { GitMutationGrantService } from '@/server/lilka/tig/domain/services/git-mutation-grant.service';
import { IdleTimerRegistryContract } from '@/server/lilka/triggers/domain/contracts/idle-timer-registry.contract';
import { FireEventTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/fire-event-trigger.use-case';
import { ConversationWorkspaceResolverService } from '@/server/lilka/workspace-lineages/domain/services/conversation-workspace-resolver.service';
import { WorkspaceLineageService } from '@/server/lilka/workspace-lineages/domain/services/workspace-lineage.service';
import { WorkspaceRootIntegrationCoordinatorService } from '@/server/lilka/workspace-lineages/domain/services/workspace-root-integration-coordinator.service';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { isHomeProjectPath } from '@/server/shared/helpers/git-workspace.helper';
import { LanguageModelUsageHelper } from '@/server/shared/helpers/language-model-usage.helper';
import type { ResolvedExecutionEntry } from '@/server/shared/types/execution-sequence';
import type {
  AssistantGenerationResult,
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
import { AgentCapabilityResolverService } from '../services/agent-capability-resolver.service';
import { AssistantStreamCollectorService } from '../services/assistant-stream-collector.service';
import { ConversationHistoryWindowService } from '../services/conversation-history-window.service';
import { ConversationTitleService } from '../services/conversation-title.service';
import { primeAsyncGenerator } from '../services/lazy-stream-fallback.helper';
import { LocalAttachmentResolverService } from '../services/local-attachment-resolver.service';
import { PromptDirectiveResolverService } from '../services/prompt-directive-resolver.service';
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
    private readonly historyWindow: ConversationHistoryWindowService,
    private readonly prepareConversationContext: PrepareConversationContextUseCase,
    private readonly conversationTitleService: ConversationTitleService,
    private readonly memoryContext: MemoryContextContract,
    private readonly moduleRef: ModuleRef,
    private readonly capabilityResolver: AgentCapabilityResolverService,
    private readonly acpWarmSession: AcpWarmSessionService,
    @InjectPinoLogger(GenerateConversationStreamUseCase.name)
    private readonly logger: PinoLogger,
    @Optional() private readonly executionTraces?: ExecutionTraceService,
    @Optional() private readonly executionJournal?: ExecutionJournalService,
    @Optional() private readonly knowledgeContext?: KnowledgeContextContract,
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
    const journalState: { call: ExecutionModelCallEntity | null; buffer: JournalPartBuffer | null } = { call: null, buffer: null };
    let assistantPersisted = false;
    /** Tracks the model entity that was actually used for cost calculation (ISSUE 1). */
    let usedModelEntity: ModelEntity | null | undefined;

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
    const effectiveWorkspace = await this.resolveEffectiveWorkspace(conversationId, (conversation.projectId ?? input.projectId) as UUID | undefined);
    if (effectiveWorkspace) await this.beginWorkspaceActivity(effectiveWorkspace.lineage.id);
    const effectiveContext = effectiveWorkspace ? { ...input.context, currentPath: effectiveWorkspace.worktreePath } : input.context;

    // Reset idle timers on every chat message (not agency/task executions)
    if (conversation.kind !== ConversationKind.AGENCY) {
      this.resetIdleTimers();
    }

    const [resolvedPrompt, attachmentParts, userSettings] = await Promise.all([
      this.promptDirectiveResolver.resolve(input.userPrompt, (conversation.projectId ?? input.projectId) as UUID | null | undefined),
      agent.model ? this.localAttachmentResolver.resolve(input.attachments ?? [], agent.model) : Promise.resolve([]),
      this.userSettingsService.getOrCreateDefault(),
    ]);

    const parsedPrompt: ParsedUserPrompt[] = [
      ...this.userPromptParser.parse(resolvedPrompt.prompt),
      ...resolvedPrompt.parts,
      ...attachmentParts,
      ...(input.uploadedAttachmentParts ?? []),
    ];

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
    const titleMessageCount = loadedConversationHistory.filter((m) => m.role === MessageRole.USER).length + 1;
    const executionSequence = agent.resolvedExecutionSequence ?? [];
    const isAcpAgent = executionSequence.length > 0 && executionSequence[0].type === 'acp';
    let history = activeContextHistory;
    let conversationContext: string | undefined;

    // Memory context is built for every agent, regardless of backend type.
    const activeProjectId = conversation.projectId ?? input.projectId ?? null;
    const [memoryOnlyContext, linkedKnowledgeContext] = await Promise.all([
      this.memoryContext.buildContext({
        agentId: input.agentId,
        projectId: activeProjectId,
        agencyId: conversation.kind === ConversationKind.AGENCY ? (conversation.targetId ?? null) : null,
        conversationId,
        query: input.userPrompt,
      }),
      this.knowledgeContext?.buildContext({ agentId: input.agentId, projectId: activeProjectId, query: input.userPrompt }) ?? Promise.resolve(''),
    ]);
    const memoryContext = [memoryOnlyContext, linkedKnowledgeContext].filter(Boolean).join('\n\n');

    // Legacy single-backend preparation. Unified sequences rebuild below for every
    // backend attempt so ACP -> model and differently-sized model fallbacks never
    // inherit a context window prepared for another backend.
    const firstModelEntry = executionSequence.find((e): e is Extract<typeof e, { type: 'model' }> => e.type === 'model');
    const firstModelEntity = firstModelEntry?.entity;

    if (firstModelEntity && executionSequence.length === 0 && !isAcpAgent) {
      const preparedContext = await this.prepareConversationContext.execute({
        conversationId,
        strategy: agent.contextStrategy,
        history: activeContextHistory,
        currentPrompt: parsedPrompt,
        model: firstModelEntity,
        contextOverhead: [memoryContext],
      });
      history = preparedContext.history;
      conversationContext = preparedContext.conversationContext;
    } else if (firstModelEntity && executionSequence.length === 0) {
      history = this.historyWindow.bound({
        history: activeContextHistory,
        currentPrompt: parsedPrompt,
        model: firstModelEntity,
      });
    }

    const userMessage = await this.messagesRepository.createUserConversationMessage(conversationId, parsedPrompt);
    const projectId = conversation.projectId ?? input.projectId;
    const generationRunId = randomUUID();
    const directChangeScope =
      effectiveWorkspace && conversation.kind !== ConversationKind.AGENCY
        ? await this.prepareDirectChangeScope({
            projectId: projectId as UUID,
            conversationId,
            agentId: input.agentId,
            generationRunId,
            workspace: effectiveWorkspace,
          })
        : null;
    const tigGitContext = directChangeScope ? {
      turnId: generationRunId,
      scopeId: directChangeScope.id,
      repositoryId: effectiveWorkspace?.lineage.repositoryId ?? effectiveWorkspace?.lineage.id ?? directChangeScope.repositoryPath,
      userInstruction: input.userPrompt,
    } : undefined;
    if (tigGitContext) this.moduleRef.get(GitMutationGrantService, { strict: false }).issue(tigGitContext);
    // For non-git projects: create a hash_manifest scope directly
    let hashManifestScope: ChangeScopeEntity | null = null;
    if (!directChangeScope && !effectiveWorkspace && projectId && conversation.kind !== ConversationKind.AGENCY) {
      hashManifestScope = await this.prepareHashManifestScope({
        projectId: projectId as UUID,
        conversationId,
        agentId: input.agentId,
        generationRunId,
      });
    }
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
      // Calling next() on an async generator is the actual provider I/O boundary.
      await this.executionJournal.markModelCallSent(call.id);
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
      // --- Unified execution sequence loop ---
      // Fallback through legacy fields if executionSequence is empty (backward compat)
      if (executionSequence.length === 0) {
        // Legacy path: use old isAcpAgent detection and old resolution
        const legacyIsAcp = agent.type === AgentType.ACP || agent.type === AgentType.SYSTEM || Boolean(agent.acpCommand) || Boolean(agent.acpProvider);
        if (legacyIsAcp) {
          const { skills } = await this.capabilityResolver.resolve(input.agentId, conversation.projectId ?? input.projectId);
          const acpProviders = this.resolveAcpProviderSequence(agent);
          if (acpProviders.length === 0) throw new Error(`Agent ${agent.id} has no execution backend configured`);

          await startJournalAttempt(1, 'acp', acpProviders[0].name);

          resultStream = this.acpStream.generateStream({
            agent,
            history,
            userPrompt: input.userPrompt,
            workspaceCwd: effectiveContext?.currentPath,
            abortSignal: input.abortSignal,
            skills,
            permittedMcps: this.resolvePermittedMcps(agent),
            memoryContext,
            acpCommand: acpProviders[0].command,
            acpArgs: acpProviders[0].args?.length ? JSON.stringify(acpProviders[0].args) : null,
            acpEnv: acpProviders[0].envData ? JSON.stringify(acpProviders[0].envData) : null,
            tigGitContext,
            onContextReady: (contextSnapshot) =>
              this.captureConversationTraceContext(
                conversationTrace?.id,
                contextSnapshot,
                { ...input, context: effectiveContext },
                memoryContext,
                linkedKnowledgeContext,
                userMessage.id,
              ),
          });
        } else if (agent.model) {
          await startJournalAttempt(1, 'model', agent.model.id);
          usedModelEntity = agent.model;
          resultStream = this.aiContract.generateStream({
            agent: { ...agent, systemPrompt },
            userSettings,
            parsedPrompt,
            history,
            model: agent.model,
            context: effectiveContext,
            memoryContext,
            conversationContext,
            projectId: conversation.projectId ?? input.projectId,
            abortSignal: input.abortSignal,
            modelCallId: journalState.call?.id,
            conversationId,
            agentId: input.agentId,
            tigGitContext,
            onContextReady: (contextSnapshot) =>
              this.captureConversationTraceContext(
                conversationTrace?.id,
                contextSnapshot,
                { ...input, context: effectiveContext },
                memoryContext,
                linkedKnowledgeContext,
                userMessage.id,
              ),
          });
        } else {
          throw new Error(`Agent ${agent.id} has no execution backend configured`);
        }
      } else {
        // New unified path: iterate the execution sequence
        const { skills } = await this.capabilityResolver.resolve(input.agentId, conversation.projectId ?? input.projectId);
        let lastError: unknown;
        let warmConnection: ReturnType<AcpWarmSessionService['acquire']> | undefined;

        // Warm session only applies to the first entry if it's ACP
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

            const previousEntry = index > 0 ? executionSequence[index - 1] : undefined;
            const nextEntry = index < executionSequence.length - 1 ? executionSequence[index + 1] : undefined;
            const entryName = this.getExecutionEntryName(entry);
            const previousName = previousEntry ? this.getExecutionEntryName(previousEntry) : undefined;

            try {
              if (index > 0 && previousName) {
                yield { type: 'provider-fallback' as const, from: previousName, to: entryName, providerType: entry.type };
              }

              await startJournalAttempt(index + 1, entry.type, entry.type === 'model' ? entry.entity.id : entry.entity.name);

              if (entry.type === 'acp') {
                resultStream = this.acpStream.generateStream({
                  agent,
                  history: activeContextHistory,
                  userPrompt: input.userPrompt,
                  workspaceCwd: effectiveContext?.currentPath,
                  abortSignal: input.abortSignal,
                  skills,
                  permittedMcps: this.resolvePermittedMcps(agent),
                  memoryContext,
                  acpCommand: entry.entity.command,
                  acpArgs: entry.entity.args?.length ? JSON.stringify(entry.entity.args) : null,
                  acpEnv: entry.entity.envData ? JSON.stringify(entry.entity.envData) : null,
                  connection: index === 0 ? warmConnection : undefined,
                  keepAlive: index === 0 && Boolean(warmConnection),
                  tigGitContext,
                  onContextReady: (contextSnapshot) =>
                    this.captureConversationTraceContext(
                      conversationTrace?.id,
                      contextSnapshot,
                      { ...input, context: effectiveContext },
                      memoryContext,
                      linkedKnowledgeContext,
                      userMessage.id,
                    ),
                });
              } else {
                const backendContext = await this.prepareConversationContext.execute({
                  conversationId,
                  strategy: agent.contextStrategy,
                  history: activeContextHistory,
                  currentPrompt: parsedPrompt,
                  model: entry.entity,
                  contextOverhead: [memoryContext],
                });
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
                  conversationContext: backendContext.conversationContext,
                  projectId: conversation.projectId ?? input.projectId,
                  abortSignal: input.abortSignal,
                  modelCallId: journalState.call?.id,
                  conversationId,
                  agentId: input.agentId,
                  tigGitContext,
                  onContextReady: (contextSnapshot) =>
                    this.captureConversationTraceContext(
                      conversationTrace?.id,
                      contextSnapshot,
                      { ...input, context: effectiveContext },
                      memoryContext,
                      linkedKnowledgeContext,
                      userMessage.id,
                    ),
                });
              }

              resultStream = await primeAsyncGenerator(resultStream);
              // Track which entry actually succeeded for cost calculation
              usedModelEntity = entry.type === 'model' ? entry.entity : null;
              // If we got a stream without throwing, break the loop
              break;
            } catch (error) {
              lastError = error;
              if (journalState.call) await this.executionJournal?.closeModelCall(journalState.call.id, 'failed', { error, backendAttempt: index + 1 });

              // Invalidate warm session on first ACP failure
              if (index === 0 && input.warmSessionId && warmConnection) {
                this.acpWarmSession.invalidate(input.warmSessionId, this.errorMessage(error));
                warmConnection = undefined;
              }

              // Check if we can retry with the next entry
              const canRetry = !input.abortSignal?.aborted && !this.isAbortError(error) && nextEntry !== undefined && this.isRetryableError(error, entry.type);
              if (canRetry && nextEntry) {
                this.logger.warn(
                  `[stream:unified-fallback] agent="${agent.name}" failedBackend="${entryName}" (${entry.type}) nextBackend="${this.getExecutionEntryName(nextEntry)}" reason="${this.errorMessage(error)}"`,
                );
                continue;
              }

              throw error;
            }
          }

          if (!resultStream) {
            throw lastError instanceof Error ? lastError : new Error(`All execution backends failed for agent ${agent.id}`);
          }
        } finally {
          if (input.warmSessionId && warmConnection) {
            this.acpWarmSession.releaseAcquire(input.warmSessionId);
          }
        }
      }

      const generation = yield* this.streamCollector.forward(
        resultStream as AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown>,
        (chunk) => {
          journalState.buffer?.append(chunk);
          if (chunk.type === 'tool-call' || chunk.type === 'tool-result' || chunk.type === 'tool-error' || chunk.type === 'reasoning-delta') {
            partialStreamParts.push(chunk as StoredStreamPart);
          }
        },
        (text) => {
          partialText += text;
        },
      );
      await journalState.buffer?.flush();

      // Use the model that actually ran for cost calculation, falling back to agent.model for legacy path
      const costModel = usedModelEntity ?? agent.model;
      if (generation.usage && costModel) {
        generation.usage.costUsd = LanguageModelUsageHelper.calculateCost({
          inputTokens: generation.usage.inputTokens,
          outputTokens: generation.usage.outputTokens,
          pricePerMTokensIn: costModel.pricePerMTokensIn,
          pricePerMTokensOut: costModel.pricePerMTokensOut,
        });
        generation.usage.contextWindow = costModel.contextWindow ?? undefined;
      }

      const assistantMessage = await this.messagesRepository.createAssistantConversationMessage(conversationId, generation);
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

      if (effectiveWorkspace) {
        await this.persistConversationRevision({
          conversationId,
          projectId: conversation.projectId ?? input.projectId ?? null,
          generationRunId,
          workspace: effectiveWorkspace,
          scope: directChangeScope,
        });
      }
      if (directChangeScope) {
        await this.finalizeDirectChangeScope(directChangeScope, generationRunId, true);
      }
      if (hashManifestScope) {
        await this.finalizeDirectChangeScope(hashManifestScope, generationRunId, true);
      }

      this.fireAgentResponseCompleteTriggers(conversationId, conversation.projectId ?? input.projectId);
      if (conversation.kind !== ConversationKind.AGENCY) {
        this.resetIdleTimers();
      }

      await this.conversationService.touch(conversationId);
      const checkpointProjectId = conversation.projectId ?? input.projectId;
      if (checkpointProjectId) void this.moduleRef.get(HarnessCheckpointService, { strict: false }).conversationCompleted({
        projectId: checkpointProjectId,
        conversationId,
        messageId: assistantMessage.id,
        textLength: generation.text.length,
        occurredAt: assistantMessage.persistedAt ?? new Date(),
      });
      if (effectiveWorkspace) await this.completeWorkspaceActivity(effectiveWorkspace.lineage.id);

      // Title generation starts AFTER the main stream completes.
      // This avoids contention with local models that serialize inference requests.
      const titleGeneration = this.conversationTitleService
        .generateAndUpdate({
          conversationId,
          agentId: input.agentId,
          userPrompt: input.userPrompt,
          messageCount: titleMessageCount,
          isTask: false,
          userSettings,
        })
        .catch((err) => {
          this.logger.warn(`Title generation failed (fire-and-forget): ${this.errorMessage(err)}`);
        });
      void titleGeneration.finally(() => this.scheduleProjectMemoryExtraction(conversationId));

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
      if (conversationTrace) await this.executionTraces?.closeExecution(conversationTrace.id, 'failed', { error }).catch(() => undefined);
      if (!assistantPersisted && resolvedConversationId && (partialText.trim().length > 0 || partialStreamParts.length > 0)) {
        const failedMessage = await this.messagesRepository.createAssistantConversationMessage(resolvedConversationId, {
          text: partialText,
          streamParts: partialStreamParts,
        });
        await this.messagesRepository.updateMessage(failedMessage.id, {
          lifecycleStatus: 'failed',
          failedAt: new Date(),
          completedAt: null,
          executionId: conversationTrace?.id ?? null,
          modelCallId: journalState.call?.id ?? null,
          generationRunId,
        });
        await this.conversationService.touch(resolvedConversationId);
      }
      if (effectiveWorkspace) await this.completeWorkspaceActivity(effectiveWorkspace.lineage.id).catch(() => undefined);
      // Failed runs may still have changed files. Preserve that partial result in
      // the run-owned scope so Cowork never silently loses agent output.
      if (directChangeScope) await this.finalizeDirectChangeScope(directChangeScope, generationRunId, true);
      if (hashManifestScope) await this.finalizeDirectChangeScope(hashManifestScope, generationRunId, true);

      this.logger.error(
        `Failed to generate conversation message stream: ${JSON.stringify({ conversationId: input.conversationId, error: this.errorMessage(error) })}`,
      );

      throw error;
    } finally {
      if (directChangeScope) {
        try {
          this.moduleRef.get(GitMutationGrantService, { strict: false }).revoke(generationRunId, directChangeScope.id);
        } catch {
          // Feature-gated rollback may run without TIG providers.
        }
      }
      if (resultStream?.return) {
        await resultStream.return(undefined as never);
      }
    }
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }

  private resolvePermittedMcps(agent: AgentEntity): AcpPermittedMcp[] {
    return (agent.toolCallPermissions ?? []).flatMap((permission) => {
      if (permission.kind !== ToolCallPermissionKind.MCP || !permission.mcp) return [];
      const mcp = permission.mcp;
      return [{ name: mcp.name, transport: mcp.transport, command: mcp.command, args: mcp.args, url: mcp.url, envData: mcp.envData }];
    });
  }

  private resolveAcpProviderSequence(agent: AgentEntity): Array<{ name: string; command: string; args?: string[]; envData?: Record<string, string> }> {
    const providers: Array<{ name: string; command: string; args?: string[]; envData?: Record<string, string> }> = [];

    if (agent.acpProvider) {
      providers.push(agent.acpProvider);
    } else if (agent.acpCommand) {
      // Backward compat: use inline fields if no provider entity
      providers.push({
        name: agent.name,
        command: agent.acpCommand,
        args: agent.acpArgs ? JSON.parse(agent.acpArgs) : undefined,
        envData: agent.acpEnv ? JSON.parse(agent.acpEnv) : undefined,
      });
    }

    if (agent.fallbackAcpProviders) {
      providers.push(...agent.fallbackAcpProviders);
    }

    return providers;
  }

  private isAcpRetryableError(error: unknown): boolean {
    if (this.isAbortError(error)) return false;
    if (error instanceof Error) {
      const msg = error.message.toLowerCase();
      // Retryable: spawn failures, timeouts, process crashes
      return (
        msg.includes('spawn') ||
        msg.includes('enoent') ||
        msg.includes('timeout') ||
        msg.includes('exited') ||
        msg.includes('killed') ||
        msg.includes('process')
      );
    }
    return false;
  }

  private isRetryableError(error: unknown, backendType: 'acp' | 'model'): boolean {
    if (this.isAbortError(error)) return false;
    if (backendType === 'acp') return this.isAcpRetryableError(error);
    // For model: rate limits, server errors, network failures
    if (error instanceof Error) {
      const msg = error.message.toLowerCase();
      return msg.includes('rate') || msg.includes('429') || msg.includes('503') || msg.includes('500') || msg.includes('timeout') || msg.includes('econnreset');
    }
    return false;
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
    return entry.entity.name ?? 'Model';
  }

  private fireAgentResponseCompleteTriggers(conversationId: UUID, projectId?: UUID | null): void {
    if (!projectId) return;
    try {
      const fireEventTrigger = this.moduleRef.get(FireEventTriggerUseCase, { strict: false });
      const context = `Agent response completed for conversation ${conversationId}.`;
      fireEventTrigger.execute({ type: TriggerType.AGENT_RESPONSE_COMPLETE, projectId, context }).catch(() => {});
      // Preserve the existing system event for persisted triggers and internal workflows.
      fireEventTrigger.execute({ type: TriggerType.CONVERSATION_END, projectId, context }).catch(() => {});
    } catch (error) {
      this.logger.warn(`Agent response complete trigger unavailable: ${this.errorMessage(error)}`);
    }
  }

  private scheduleProjectMemoryExtraction(conversationId: UUID): void {
    try {
      const coordinator = this.moduleRef.get(ProjectMemoryExtractionCoordinatorService, { strict: false });
      coordinator.schedule(conversationId);
    } catch (error) {
      this.logger.warn(`Project memory extraction unavailable: ${this.errorMessage(error)}`);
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
    memoryContext: string,
    knowledgeContext: string,
    userMessageId: string,
  ): Promise<void> {
    if (!traceId || !this.executionTraces) return;
    await this.executionTraces.captureConversationContext(traceId, {
      context: {
        ...contextSnapshot,
        canonicalMessageIds: [userMessageId],
        memoryContext,
        knowledgeContext,
        workspace: input.context ?? null,
        attachments: [...(input.attachments ?? []), ...(input.uploadedAttachmentParts ?? [])],
        timestamp: new Date().toISOString(),
      },
    });
  }

  private async resolveEffectiveWorkspace(conversationId: UUID, projectId?: UUID) {
    if (!projectId) return null;
    const resolver = this.moduleRef.get(ConversationWorkspaceResolverService, { strict: false });
    return resolver.resolve(conversationId, projectId);
  }

  private async beginWorkspaceActivity(lineageId: string): Promise<void> {
    const coordinator = this.moduleRef.get(WorkspaceRootIntegrationCoordinatorService, { strict: false });
    await coordinator.synchronizePending(lineageId);
    const service = this.moduleRef.get(WorkspaceLineageService, { strict: false });
    await service.beginMeaningfulActivity(lineageId);
  }

  private async completeWorkspaceActivity(lineageId: string): Promise<void> {
    const service = this.moduleRef.get(WorkspaceLineageService, { strict: false });
    await service.recordMeaningfulActivity(lineageId);
  }

  private async persistConversationRevision(input: {
    conversationId: UUID;
    projectId: UUID | null;
    generationRunId: string;
    workspace: Awaited<ReturnType<ConversationWorkspaceResolverService['resolve']>> & {};
    scope: ChangeScopeEntity | null;
  }): Promise<void> {
    if (!input.scope) return;
    const sessions = this.moduleRef.get(TigSessionProvisioningService, { strict: false });
    for (const lineage of input.workspace.lineages) {
      if (!lineage.activeWorktreePath) throw new Error(`Workspace lineage ${lineage.id} has no active worktree.`);
      await sessions.captureAndIntegrate({
        scopeId: input.scope.id,
        repositoryId: lineage.repositoryId ?? lineage.id,
        executionId: input.generationRunId,
      });
    }
  }

  private async prepareDirectChangeScope(input: {
    projectId: UUID;
    conversationId: UUID;
    agentId: UUID;
    generationRunId: string;
    workspace: NonNullable<Awaited<ReturnType<ConversationWorkspaceResolverService['resolve']>>>;
  }): Promise<ChangeScopeEntity | null> {
    try {
      const scopes = this.moduleRef.get(ChangeScopeService, { strict: false });
      const scope = await scopes.ensureAgentRunScope({
        projectId: input.projectId,
        agentId: input.agentId,
        conversationId: input.conversationId,
        generationRunId: input.generationRunId,
        repositoryPath: input.workspace.repositoryPath,
        destinationBranch: input.workspace.lineage.destinationBranch,
        baseSha: input.workspace.lineage.continuationHeadSha,
        headSha: input.workspace.lineage.continuationHeadSha,
        workspacePath: input.workspace.worktreePath,
        legacyLineageId: input.workspace.lineage.id,
      });
      if (!scope.tigRootId) {
        const root = await this.moduleRef.get(TigRootService, { strict: false }).ensurePrincipal(input.projectId);
        scope.tigRootId = root.id;
        await this.moduleRef.get(ChangeScopeRepository, { strict: false }).update(scope.id, { tigRootId: root.id });
      }
      const session = await this.moduleRef.get(TigSessionProvisioningService, { strict: false }).adopt({
        projectId: input.projectId,
        rootId: scope.tigRootId,
        scopeId: scope.id,
        repositoryId: input.workspace.lineage.repositoryId ?? input.workspace.lineage.id,
        repositoryPath: input.workspace.repositoryPath,
        repositoryRelativePath: input.workspace.lineage.repositoryRelativePath ?? '.',
        workspacePath: input.workspace.worktreePath,
        materializedPath: input.workspace.repositoryPath,
        legacyWorkspaceRootId: input.workspace.lineage.workspaceRootId,
        executionId: input.generationRunId,
        primary: true,
      });
      scope.tigSessionId = session.id;
      scope.rootCheckpointId = session.baseCheckpointId;
      scope.currentCheckpointId = session.currentCheckpointId;
      if (input.workspace.lineages.length > 1 || input.workspace.bundle) {
        for (const lineage of input.workspace.lineages) {
          if (!lineage.activeWorktreePath) throw new Error(`Workspace lineage ${lineage.id} has no active worktree.`);
          await scopes.attachRepositoryWorkspace(scope.id, {
            repositoryId: lineage.repositoryId ?? lineage.id,
            repositoryRelativePath: lineage.repositoryRelativePath ?? '.',
            repositoryPath: lineage.repositoryPath,
            workspacePath: lineage.activeWorktreePath,
            workspaceBundleId: input.workspace.bundle?.id ?? lineage.workspaceBundleId ?? null,
            lineageId: lineage.id,
            workspaceSessionId: lineage.activeSessionId ?? null,
            destinationBranch: lineage.destinationBranch,
            baseSha: lineage.continuationHeadSha || lineage.baseSha,
            headSha: lineage.continuationHeadSha || lineage.baseSha,
          });
          if (lineage.id !== input.workspace.lineage.id) {
            await this.moduleRef.get(TigSessionProvisioningService, { strict: false }).adopt({
              projectId: input.projectId,
              rootId: scope.tigRootId,
              scopeId: scope.id,
              repositoryId: lineage.repositoryId ?? lineage.id,
              repositoryPath: lineage.repositoryPath,
              repositoryRelativePath: lineage.repositoryRelativePath ?? '.',
              workspacePath: lineage.activeWorktreePath,
              materializedPath: lineage.repositoryPath,
              legacyWorkspaceRootId: lineage.workspaceRootId,
              executionId: input.generationRunId,
              primary: false,
            });
          }
        }
        if (input.workspace.workspaceFiles) {
          await scopes.attachRepositoryWorkspace(scope.id, {
            ...input.workspace.workspaceFiles,
            workspaceBundleId: input.workspace.bundle?.id ?? null,
            lineageId: null,
            workspaceSessionId: null,
            headSha: input.workspace.workspaceFiles.baseSha,
          });
        }
      }
      await scopes.openLease({
        scopeId: scope.id,
        executionId: input.generationRunId,
        agentId: input.agentId,
        attemptId: input.generationRunId,
      });
      this.moduleRef.get(ChangeScopeLiveTrackingService, { strict: false }).start(scope.id, input.workspace.worktreePath, input.generationRunId);
      return scope;
    } catch (error) {
      this.logger.warn(`Direct change scope unavailable: ${this.errorMessage(error)}`);
      return null;
    }
  }

  private async finalizeDirectChangeScope(scope: ChangeScopeEntity, generationRunId: string, capture: boolean): Promise<void> {
    try {
      const scopes = this.moduleRef.get(ChangeScopeService, { strict: false });
      const liveTracking = this.moduleRef.get(ChangeScopeLiveTrackingService, { strict: false });
      // Stop this consumer's participation in live tracking. If other consumers remain
      // (e.g. concurrent messages), the tracker stays alive. flush=true ensures a
      // final snapshot is captured when this is the last consumer.
      await liveTracking.stop(scope.id, generationRunId, capture);
      await scopes.closeLease(scope.id, generationRunId, generationRunId);
    } catch (error) {
      this.logger.warn(`Direct change scope finalization failed: ${this.errorMessage(error)}`);
    }
  }

  private async prepareHashManifestScope(input: {
    projectId: UUID;
    conversationId: UUID;
    agentId: UUID;
    generationRunId: string;
  }): Promise<ChangeScopeEntity | null> {
    try {
      const projectRepo = this.moduleRef.get(getRepositoryToken(ProjectEntity), { strict: false }) as Repository<ProjectEntity>;
      const project = await projectRepo.findOne({ where: { id: input.projectId } });
      if (!project?.localFolderPath || isHomeProjectPath(project.localFolderPath)) return null;

      const scopes = this.moduleRef.get(ChangeScopeService, { strict: false });
      const scope = await scopes.ensureAgentRunScope({
        projectId: input.projectId,
        agentId: input.agentId,
        conversationId: input.conversationId,
        generationRunId: input.generationRunId,
        repositoryPath: project.localFolderPath,
        destinationBranch: 'hash_manifest',
        baseSha: `manifest:${input.conversationId.slice(0, 16)}`,
        workspacePath: project.localFolderPath,
        workspaceDriver: 'hash_manifest',
      });

      // Capture baseline manifest on first scope creation
      const manifests = this.moduleRef.get(ChangeBaselineManifestRepository, { strict: false });
      const existingManifest = await manifests.findByScopeId(scope.id);
      if (!existingManifest) {
        const hashManifest = this.moduleRef.get(HashManifestService, { strict: false });
        const manifest = await hashManifest.captureBaseline(project.localFolderPath);
        await manifests.create({ scopeId: scope.id, projectRoot: project.localFolderPath, manifest });
      }

      await scopes.openLease({
        scopeId: scope.id,
        executionId: input.generationRunId,
        agentId: input.agentId,
        attemptId: input.generationRunId,
      });

      this.moduleRef.get(ChangeScopeLiveTrackingService, { strict: false }).start(scope.id, project.localFolderPath, input.generationRunId);
      return scope;
    } catch (error) {
      this.logger.warn(`Hash manifest scope unavailable: ${this.errorMessage(error)}`);
      return null;
    }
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
