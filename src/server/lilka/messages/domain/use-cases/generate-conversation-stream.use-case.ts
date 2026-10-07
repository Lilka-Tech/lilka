import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { assertAgentProjectScope } from '@/server/lilka/agents/domain/agent-project-scope';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ContextCheckpointService } from '@/server/lilka/execution-traces/application/services/context-checkpoint.service';
import { ExecutionJournalService } from '@/server/lilka/execution-traces/application/services/execution-journal.service';
import { ExecutionTraceService } from '@/server/lilka/execution-traces/application/services/execution-trace.service';
import { JournalPartBuffer } from '@/server/lilka/execution-traces/application/services/journal-part-buffer';
import type { ContextCheckpointEntity } from '@/server/lilka/execution-traces/domain/entities/context-checkpoint.entity';
import type { ExecutionModelCallEntity } from '@/server/lilka/execution-traces/domain/entities/execution-model-call.entity';
import { GuideResolverService } from '@/server/lilka/guides/application/guide-resolver.service';
import type { ResolvedGuideContext } from '@/server/lilka/guides/domain/guide.types';
import { HarnessCheckpointService } from '@/server/lilka/harness/application/services/harness-checkpoint.service';
import type { MemoryContextBundle } from '@/server/lilka/memories/domain/services/memory-context.types';
import { renderMemoryContextBundle } from '@/server/lilka/memories/domain/services/memory-context.types';
import { resolvePrivateMemoryPrincipal } from '@/server/lilka/memories/domain/services/private-memory-principal';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { IdleTimerRegistryContract } from '@/server/lilka/triggers/domain/contracts/idle-timer-registry.contract';
import { FireEventTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/fire-event-trigger.use-case';
import { resolveAuthorIdentity } from '@/server/lilka/user-settings/domain/services/author-identity.resolver';
import { WorktreeService } from '@/server/lilka/worktrees/domain/services/worktree.service';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { resolveGenerationCostModel } from '@/server/shared/helpers/generation-cost-model.helper';
import { mergeHookContexts } from '@/server/shared/helpers/hook-command-output.helper';
import { LanguageModelUsageHelper } from '@/server/shared/helpers/language-model-usage.helper';
import type { DecisionGraphV1 } from '@/server/shared/types/decision-graph';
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
import { ConversationContextHookContract } from '../contracts/conversation-context-hook.contract';
import { KnowledgeContextContract } from '../contracts/knowledge-context.contract';
import { MemoryContextContract } from '../contracts/memory-context.contract';
import { SystemOneChatPort } from '../contracts/system-one-chat.port';
import { UserSettingsContract } from '../contracts/user-settings.contract';
import { MessagesRepository } from '../repositories/messages.repository';
import { AcpUserPromptCoordinator } from '../services/acp-user-prompt-coordinator.service';
import { AcpWarmSessionService } from '../services/acp-warm-session.service';
import { AgentCapabilityResolverService } from '../services/agent-capability-resolver.service';
import { resolveAgentExecutionEntries } from '../services/agent-execution-sequence';
import { AssistantStreamCollectorService } from '../services/assistant-stream-collector.service';
import { resolveEffectiveContextWindow } from '../services/context-window-policy';
import { FallbackContinuationService, type FallbackContinuationState } from '../services/fallback-continuation.service';
import {
  guideInstructionBlocks,
  type InstructionBlock,
  knowledgeInstructionBlock,
  memoryInstructionBlocks,
  projectInstructionsInstructionBlock,
} from '../services/instruction-context';
import { isInternalPersistenceError } from '../services/internal-persistence-error';
import { LocalAttachmentResolverService } from '../services/local-attachment-resolver.service';
import { ObservedGenerationMetrics } from '../services/observed-generation-metrics';
import { PromptDirectiveResolverService } from '../services/prompt-directive-resolver.service';
import { StableAgentLifecycle } from '../services/stable-agent-lifecycle';
import { StreamIdlePauseTracker } from '../services/stream-idle-pause-tracker.service';
import { StreamIdleTimeoutError, withStreamIdleTimeout } from '../services/stream-idle-timeout';
import { mergePersistableStreamParts } from '../services/stream-part-coalescence';
import { SubagentDialogueCoordinator } from '../services/subagent-dialogue-coordinator.service';
import { SystemOneCheckpointService } from '../services/system-one-checkpoint.service';
import { UserPromptParserService } from '../services/user-prompt-parser.service';
import type { StartConversationGenerationInput } from '../types/closed-conversation-execution.types';
import { PrepareConversationContextUseCase } from './prepare-conversation-context.use-case';

function captureDecisionGraphSnapshot(
  input: StartConversationGenerationInput,
  savedGraph: DecisionGraphV1 | null | undefined,
): StartConversationGenerationInput & { generationRunId: UUID } {
  const graph = input.decisionGraphSnapshot ?? savedGraph;
  return {
    ...input,
    generationRunId: input.generationRunId ?? (randomUUID() as UUID),
    ...(graph ? { decisionGraphSnapshot: structuredClone(graph) } : {}),
  };
}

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
    private readonly streamIdlePauseTracker: StreamIdlePauseTracker,
    private readonly fallbackContinuation: FallbackContinuationService,
    @InjectPinoLogger(GenerateConversationStreamUseCase.name)
    private readonly logger: PinoLogger,
    @Optional() private readonly worktrees?: WorktreeService,
    @Optional() private readonly executionTraces?: ExecutionTraceService,
    @Optional() private readonly executionJournal?: ExecutionJournalService,
    @Optional() private readonly knowledgeContext?: KnowledgeContextContract,
    @Optional() private readonly contextCheckpoints?: ContextCheckpointService,
    @Optional() private readonly contextHooks?: ConversationContextHookContract,
    @Optional() private readonly stableLifecycle?: StableAgentLifecycle,
    @Optional() private readonly guideResolver?: GuideResolverService,
    @Optional() private readonly contextHookPlanSlot?: never,
    @Optional() private readonly subagentDialogueCoordinator?: SubagentDialogueCoordinator,
    @Optional() private readonly removedContextSelectionSlot?: never,
    @Optional() private readonly removedTelemetrySlot?: never,
    @Optional() private readonly systemOneChat?: SystemOneChatPort,
    @Optional() private readonly systemOneCheckpoints?: SystemOneCheckpointService,
  ) {}

  private withTurnHookConversationContext(base?: string, turnHook?: string | null): string | undefined {
    const merged = mergeHookContexts([base ?? '', turnHook ?? ''].filter(Boolean));
    return merged || undefined;
  }

  async *execute(input: StartConversationGenerationInput): AsyncGenerator<MessageStreamChunk, string, unknown> {
    let agent = await this.agentService.queryAgentById(input.agentId);
    if (input.compressionSourceAgentId) {
      if (input.lifecycleTrigger !== 'child' || !input.hookActionPath?.length)
        throw new BadRequestException('Compression engine inheritance requires a delegated Hook');
      const source = await this.agentService.queryAgentById(input.compressionSourceAgentId);
      assertAgentProjectScope(source, input.projectId);
      agent = {
        ...agent,
        model: source.model,
        acpProvider: source.acpProvider,
        acpCommand: source.acpCommand,
        acpArgs: source.acpArgs,
        acpEnv: source.acpEnv,
        executionSequence: source.executionSequence,
        resolvedExecutionSequence: source.resolvedExecutionSequence,
        lilkaFreeRouting: source.lilkaFreeRouting,
        acpOptions: source.lilkaFreeRouting ? null : agent.acpOptions,
        fallbackAcpProviders: source.fallbackAcpProviders,
      };
    }
    const scopedInput = captureDecisionGraphSnapshot(input, agent.decisionGraph);
    const observedStreamParts: StoredStreamPart[] = (scopedInput.systemOneResume?.observations ?? []).flatMap((observation) => [
      { type: 'tool-call' as const, toolCallId: observation.toolCallId, toolName: observation.toolName, input: {} },
      observation.ok
        ? { type: 'tool-result' as const, toolCallId: observation.toolCallId, toolName: observation.toolName, output: observation.result }
        : { type: 'tool-error' as const, toolCallId: observation.toolCallId, toolName: observation.toolName, error: observation.error ?? 'Tool failed' },
    ]) as StoredStreamPart[];
    const stream = this.executeForAgent(scopedInput, agent, observedStreamParts);
    if (!this.stableLifecycle) return yield* stream;
    const lifecycleProjectId =
      input.projectId ??
      (input.conversationId ? ((await this.conversationService.queryById(input.conversationId)).projectId ?? undefined) : undefined) ??
      agent.scopeProjectId ??
      undefined;
    const lifecycleScope = {
      runId: scopedInput.generationRunId,
      agentId: agent.id,
      projectId: lifecycleProjectId,
      userId: input.accountUserId,
      actionPath: input.hookActionPath,
    };
    const turn = this.stableLifecycle.executeStream(
      {
        boundary: 'turn',
        operationId: scopedInput.generationRunId,
        planRevision: 0,
        ...lifecycleScope,
        parentRunId: input.parentRunId,
        trigger: input.lifecycleTrigger ?? 'conversation',
        signal: input.abortSignal,
      },
      stream,
    );
    const run = this.stableLifecycle.executeStream(
      {
        boundary: 'run',
        operationId: scopedInput.generationRunId,
        planRevision: 0,
        ...lifecycleScope,
        parentRunId: input.parentRunId,
        trigger: input.lifecycleTrigger ?? 'conversation',
        signal: input.abortSignal,
      },
      turn,
    );
    return yield* run as AsyncGenerator<MessageStreamChunk, string, unknown>;
  }

  private async *executeForAgent(
    input: Parameters<GenerateConversationStreamUseCase['execute']>[0],
    agent: Awaited<ReturnType<AgentContract['queryAgentById']>>,
    observedStreamParts: StoredStreamPart[],
  ): AsyncGenerator<MessageStreamChunk, string, unknown> {
    const observedMetrics = new ObservedGenerationMetrics(Date.now, input.requestStartedAt);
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
    const fallbackEvents: Array<{
      from: string;
      to: string;
      providerType: 'model' | 'acp';
      reason: string;
      hadToolActivity?: boolean;
      continuationPartsCount?: number;
    }> = [];
    const journalState: { call: ExecutionModelCallEntity | null; buffer: JournalPartBuffer | null } = { call: null, buffer: null };
    // Each System 1 provider call (model decision) must produce a distinct, ordered
    // Activity row. The graph loops (multiple next_action decisions / tool rounds), so
    // an incrementing index guarantees a unique idempotencyKey per decision instead of
    // overwriting a single context snapshot.
    const systemOneDecisionCounter = { completed: 0 };
    let assistantPersisted = false;
    /** Tracks the model entity that was actually used for cost calculation (ISSUE 1). */
    let usedModelEntity: ModelEntity | null | undefined;
    let completedGeneration: AssistantGenerationResult | undefined;
    let continuationState: FallbackContinuationState = this.fallbackContinuation.createEmpty();

    const existingConversation = input.conversationId ? await this.conversationService.queryById(input.conversationId) : null;
    if (existingConversation && input.projectId !== undefined && input.projectId !== existingConversation.projectId) {
      throw new BadRequestException('A conversa pertence a outro projeto.');
    }
    assertAgentProjectScope(agent, existingConversation ? existingConversation.projectId : input.projectId);
    this.logger.info(
      `Loaded agent for conversation message stream: ${JSON.stringify({ conversationId: input.conversationId, agentId: input.agentId, model: agent.model?.name })}`,
    );

    const conversationId = await this.resolveConversationId({ ...input, targetName: agent.name });
    resolvedConversationId = conversationId;
    if (!input.conversationId) {
      yield { type: 'conversation-created', conversationId };
    }
    yield { type: 'generation-progress', phase: 'preparing' };
    const conversation = await this.conversationService.touch(conversationId);
    const projectId = conversation.projectId ?? input.projectId;
    const generationRunId: UUID = input.generationRunId ?? (randomUUID() as UUID);
    let workspacePath = conversation.workspaceSelection
      ? await this.worktrees?.resolveExecutionPath('conversation', conversationId, conversation.workspaceSelection)
      : null;
    if (projectId && !workspacePath && this.worktrees) {
      const workspace = await this.worktrees.listProjectWorktrees(projectId);
      // An unversioned project still has a server-owned execution root. Do not
      // accept currentPath from the client or silently pick a Git checkout.
      if (!workspace.repositories.length) workspacePath = workspace.workspacePath;
    }
    if (projectId && conversation.kind !== ConversationKind.AGENCY && !workspacePath) {
      throw new Error('Escolha um checkout ou worktree para esta conversa antes de executar o agente.');
    }
    const effectiveContext = workspacePath ? { ...input.context, currentPath: workspacePath } : input.context;

    // Reset idle timers on every chat message (not agency/task executions)
    if (conversation.kind !== ConversationKind.AGENCY) {
      this.resetIdleTimers();
    }

    const [resolvedPrompt, attachmentParts, userSettings] = await Promise.all([
      this.promptDirectiveResolver.resolve(
        input.userPrompt,
        (conversation.projectId ?? input.projectId) as UUID | null | undefined,
        input.commandId,
        input.commandOrigin,
        ...(input.commandName !== undefined ? ([input.commandName] as [string]) : []),
      ),
      this.localAttachmentResolver.resolve(input.attachments ?? [], agent.model),
      this.userSettingsService.getOrCreateDefault(),
    ]);
    const activeAccountId = input.accountUserId ?? userSettings.activeAccountId ?? null;
    const privateMemoryPrincipal = input.accountUserId ?? resolvePrivateMemoryPrincipal(userSettings);
    // Authorship is embedded on the message and frozen at send time: a stable id
    // (account when signed in, otherwise the installation-local id — never null)
    // plus a display name. No avatar/photo is stored.
    const authorIdentity = resolveAuthorIdentity(input.accountUserId ? { ...userSettings, activeAccountId: input.accountUserId } : userSettings);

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
    const history = input.systemOneResume ? activeContextHistory.filter((message) => message.generationRunId !== generationRunId) : activeContextHistory;
    let executionContextHistory = history;
    let conversationContext: string | undefined;
    let turnHookContext: string | null = null;
    let sessionContext: string | null = null;
    let guideContext: ResolvedGuideContext | undefined;
    const capturedContextPlan =
      projectId && conversation.kind !== ConversationKind.AGENCY
        ? await this.contextHooks?.capture({
            projectId,
            agentId: input.agentId,
            conversationId,
            generationRunId,
            cwd: workspacePath ?? undefined,
            prompt: input.userPrompt,
            signal: input.abortSignal,
          })
        : undefined;
    const activeProjectId = conversation.projectId ?? input.projectId ?? null;
    if (activeProjectId && this.guideResolver) {
      const guideCapabilities = await this.capabilityResolver.resolve(input.agentId, activeProjectId as UUID);
      guideContext = await this.guideResolver.resolve({
        projectId: activeProjectId,
        skipProjectInstructions: true,
        agentId: input.agentId,
        prompt: input.userPrompt,
        paths: [
          effectiveContext?.currentPath,
          effectiveContext?.worktree?.repoPath,
          effectiveContext?.worktree?.worktreePath,
          ...(input.attachments ?? []).map((attachment) => attachment.path),
          ...(input.uploadedAttachmentParts ?? []).flatMap((part) =>
            part.type === 'file' ? [part.path, part.name].filter((value): value is string => Boolean(value)) : [],
          ),
        ].filter((value): value is string => Boolean(value)),
        tools: guideCapabilities.toolPermissions.flatMap((permission) => (permission.tool?.name ? [permission.tool.name] : [])),
      });
    }
    sessionContext = selectConversationSessionContext({
      inherited: conversation.parentConversationId ? conversation.sessionContext : null,
      persisted: conversation.sessionContext,
      hookInstructions: capturedContextPlan?.instructions,
      guideInstructionsLoaded: guideContext?.injected.some((guide) => guide.kind === 'project-instructions') ?? false,
    });
    const conversationTrace = projectId ? await this.executionTraces?.ensureConversationTrace({ projectId, conversationId, generationRunId }) : null;
    if (conversationTrace && input.decisionGraphSnapshot) {
      await this.executionTraces?.appendExecutionEvent(conversationTrace.id, {
        type: 'system-one.graph.started',
        source: 'model',
        idempotencyKey: `system-one:graph:${generationRunId}`,
        payload: { revision: input.decisionGraphSnapshot.revision, version: input.decisionGraphSnapshot.version },
      });
    }
    if (conversationTrace && input.lifecycleTrigger === 'child' && input.hookActionPath?.length) {
      await this.executionTraces?.appendExecutionEvent(conversationTrace.id, {
        type: 'hook.model-run.started',
        source: 'hook',
        idempotencyKey: `hook:model-run:${generationRunId}`,
        occurredAt: new Date(),
        payload: { parentRunId: input.parentRunId ?? null, actionPath: input.hookActionPath },
      });
    }
    // Editing a past user message resends an edited prompt: supersede that
    // message and everything after it (marks them context-excluded/superseded)
    // so the conversation is effectively truncated to just before the edit,
    // then a fresh user message + generation continue from there.
    if (input.editFromMessageId && conversationId) {
      try {
        const editAnchor = await this.messagesRepository.findById(input.editFromMessageId);
        if (editAnchor.conversationId === conversationId) {
          const superseded = await this.messagesRepository.deleteConversationMessagesFrom(editAnchor);
          this.logger.info(`Edit truncation superseded ${superseded} message(s) from ${input.editFromMessageId} in ${conversationId}`);
        }
      } catch (error) {
        this.logger.warn(
          { error: error instanceof Error ? error.message : String(error), editFromMessageId: input.editFromMessageId },
          'Edit truncation skipped: anchor message not found',
        );
      }
    }
    const userMessage = input.systemOneResume
      ? loadedConversationHistory.find((message) => message.generationRunId === generationRunId && message.role === 'user')
      : await this.messagesRepository.createUserConversationMessage(
          conversationId,
          parsedPrompt,
          authorIdentity.authorId as UUID,
          generationRunId,
          authorIdentity.authorName,
        );
    if (!userMessage) throw new Error('System One resume user message was not found');
    if (resolvedPrompt.appliedCommandProvenance) {
      await this.messagesRepository.updateMessage(userMessage.id, {
        providerMetadata: {
          command: resolvedPrompt.appliedCommandProvenance,
          originalPrompt: resolvedPrompt.originalPrompt,
          effectivePrompt: resolvedPrompt.prompt,
        },
      });
    }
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
    if (projectId && conversation.kind !== ConversationKind.AGENCY) {
      turnHookContext = capturedContextPlan?.turnContext ?? null;
      if (turnHookContext) {
        conversationContext = mergeHookContexts([conversationContext ?? '', turnHookContext].filter(Boolean));
      }
      if (turnHookContext && conversationTrace) {
        await this.executionTraces?.appendExecutionEvent(conversationTrace.id, {
          type: 'context.pre_turn_hook',
          source: 'conversation',
          messageId: userMessage.id,
          idempotencyKey: `message:${userMessage.id}:pre-turn-hook`,
          occurredAt: new Date(),
          payload: { conversationId, injectedBytes: turnHookContext.length },
        });
      }
    }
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
      // Main memory is an explicit scope setting, independent from retrieval
      // hooks. Resolve the principal captured for this turn, not the account
      // that happens to be active when asynchronous work completes.
      const memoryContext: MemoryContextBundle = await this.memoryContext.buildContext({
        agent,
        userProfileId: privateMemoryPrincipal,
        projectId: activeProjectId as UUID | null,
        conversationId,
        query: '',
        abortSignal: input.abortSignal,
        traceId: conversationTrace?.id,
      });
      const preparedKnowledge = { context: '', citations: [] };
      const linkedKnowledgeContext = preparedKnowledge.context;
      const executionSequence = resolveAgentExecutionEntries(agent);
      if (input.commandOrigin === 'acp-native' && executionSequence[0]?.type !== 'acp') {
        throw new Error('Comandos nativos exigem o backend ACP selecionado.');
      }
      if (executionSequence.length === 0) {
        throw new Error(`Agent ${agent.id} has no execution backend configured`);
      }

      const { skills } = await this.capabilityResolver.resolve(input.agentId, conversation.projectId ?? input.projectId);
      let lastError: unknown;
      let warmConnection: Awaited<ReturnType<AcpWarmSessionService['acquire']>> | undefined;
      continuationState = this.fallbackContinuation.createEmpty();

      if (input.warmSessionId && executionSequence[0].type === 'acp' && projectId) {
        try {
          const warmSessionId = input.warmSessionId;
          const acquire = () =>
            this.acpWarmSession.acquire(warmSessionId, {
              projectId,
              conversationId,
              agentId: agent.id,
              workspaceCwd: effectiveContext?.currentPath,
            });
          warmConnection = await acquire();
        } catch (error) {
          this.logger.warn(`ACP warm session unavailable, falling back to ephemeral spawn: ${this.errorMessage(error)}`);
        }
      }

      try {
        for (const [index, entry] of executionSequence.entries()) {
          partialText = '';
          partialStreamParts.length = 0;

          const nextEntry = index < executionSequence.length - 1 ? executionSequence[index + 1] : undefined;
          const entryName = this.getExecutionEntryName(entry);
          const attemptController = new AbortController();
          const attemptSignal = input.abortSignal ? AbortSignal.any([input.abortSignal, attemptController.signal]) : attemptController.signal;
          const continuationHandoff = this.fallbackContinuation.toHandoff(continuationState);

          try {
            await startJournalAttempt(index + 1, entry.type, entry.type === 'model' ? entry.entity.id : entry.entity.name);

            if (entry.type === 'acp') {
              const handoffHistory = this.fallbackContinuation.prependHandoffHistory(executionContextHistory, continuationHandoff);
              const backendContext = await this.prepareConversationContext.execute({
                conversationId,
                strategy: agent.contextStrategy,
                history: handoffHistory,
                durableHistory: input.systemOneResume
                  ? loadedConversationHistory.filter((message) => message.generationRunId !== generationRunId)
                  : loadedConversationHistory,
                currentPrompt: parsedPrompt,
                backend: 'acp',
                contextOverhead: [
                  agent.systemPrompt ?? '',
                  renderMemoryContextBundle(memoryContext),
                  sessionContext ?? '',
                  linkedKnowledgeContext ?? '',
                  ...guideInstructionBlocks(guideContext).map((block) => block.content),
                ],
                projectId: conversation.projectId ?? input.projectId,
                traceId: conversationTrace?.id,
                agentId: agent.id,
                userId: input.accountUserId,
                generationRunId,
              });
              executionContextHistory = backendContext.history;
              const conversationContextWithHandoff = this.fallbackContinuation.appendToConversationContext(
                this.withTurnHookConversationContext(backendContext.conversationContext, turnHookContext),
                continuationHandoff,
              );
              if (backendContext.checkpointCreated && backendContext.checkpoint) {
                yield { type: 'context-compacted', checkpoint: this.toContextCheckpointEvent(backendContext.checkpoint) };
              }
              if (backendContext.checkpoint && journalState.call && this.contextCheckpoints) {
                await this.contextCheckpoints.linkResumeModelCall(backendContext.checkpoint.id, journalState.call.id);
              }
              await this.markJournalCallSent(journalState);
              resultStream = this.acpStream.generateStream({
                memoryPrincipal: privateMemoryPrincipal,
                agent,
                engine: { kind: 'acp', id: entry.entity.id },
                ...(input.compressionSourceAgentId ? { nativePermissionPolicy: 'deny' as const } : {}),
                traceId: conversationTrace?.id,
                modelCallId: journalState.call?.id,
                history: backendContext.history,
                userPrompt: await resolveAcpPrompt(),
                images: parsedPrompt.flatMap((part) => {
                  if (part.type !== 'file' || !part.mediaType.startsWith('image/') || !part.dataUrl) return [];
                  return [{ mimeType: part.mediaType, data: part.dataUrl.slice(part.dataUrl.indexOf(',') + 1) }];
                }),
                workspaceCwd: effectiveContext?.currentPath,
                projectId: conversation.projectId ?? input.projectId,
                abortSignal: attemptSignal,
                skills,
                permittedMcps: this.resolvePermittedMcps(agent),
                memoryContext,
                knowledgeContext: linkedKnowledgeContext,
                conversationContext: conversationContextWithHandoff,
                sessionContext: sessionContext ?? undefined,
                guideContext,
                contextWindowCapTokens: input.compressionSourceAgentId ? null : userSettings.contextWindowCapTokens,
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
                    resolvedPrompt,
                  ),
              });
            } else {
              const handoffHistory = this.fallbackContinuation.prependHandoffHistory(executionContextHistory, continuationHandoff);
              const backendContext = await this.prepareConversationContext.execute({
                conversationId,
                strategy: agent.contextStrategy,
                history: handoffHistory,
                durableHistory: input.systemOneResume
                  ? loadedConversationHistory.filter((message) => message.generationRunId !== generationRunId)
                  : loadedConversationHistory,
                currentPrompt: parsedPrompt,
                backend: 'model',
                model: this.withContextWindowCap(entry.entity, input.compressionSourceAgentId ? null : userSettings.contextWindowCapTokens),
                contextOverhead: [
                  agent.systemPrompt ?? '',
                  renderMemoryContextBundle(memoryContext),
                  sessionContext ?? '',
                  linkedKnowledgeContext ?? '',
                  ...guideInstructionBlocks(guideContext).map((block) => block.content),
                ],
                projectId: conversation.projectId ?? input.projectId,
                traceId: conversationTrace?.id,
                agentId: agent.id,
                userId: input.accountUserId,
                generationRunId,
              });
              executionContextHistory = backendContext.history;
              const conversationContextWithHandoff = this.fallbackContinuation.appendToConversationContext(
                this.withTurnHookConversationContext(backendContext.conversationContext, turnHookContext),
                continuationHandoff,
              );
              if (backendContext.checkpointCreated && backendContext.checkpoint) {
                yield { type: 'context-compacted', checkpoint: this.toContextCheckpointEvent(backendContext.checkpoint) };
              }
              if (backendContext.checkpoint && journalState.call && this.contextCheckpoints) {
                await this.contextCheckpoints.linkResumeModelCall(backendContext.checkpoint.id, journalState.call.id);
              }
              // For the unified sequence, disable internal model fallback (fallbackModels=[])
              // since the unified sequence is the single source of fallback order.
              const systemOneBlocks: InstructionBlock[] =
                entry.entity.interactionKind === 'choice'
                  ? [
                      ...memoryInstructionBlocks(memoryContext),
                      ...guideInstructionBlocks(guideContext),
                      ...[knowledgeInstructionBlock(linkedKnowledgeContext)].filter((block): block is InstructionBlock => Boolean(block)),
                      ...[projectInstructionsInstructionBlock(sessionContext ?? '')].filter((block): block is InstructionBlock => Boolean(block)),
                      ...(conversationContextWithHandoff ? [{ source: 'conversation' as const, content: conversationContextWithHandoff }] : []),
                      ...(backendContext.history.length ? [{ source: 'conversation' as const, content: JSON.stringify(backendContext.history) }] : []),
                    ]
                  : [];
              resultStream =
                entry.entity.interactionKind === 'choice'
                  ? this.requireSystemOneChat().run({
                      memoryPrincipal: privateMemoryPrincipal,
                      agent,
                      decisionGraph: this.requireDecisionGraph(input.decisionGraphSnapshot),
                      model: entry.entity,
                      userSettings,
                      userPrompt: resolvedPrompt.prompt,
                      systemPrompt,
                      instructionBlocks: systemOneBlocks,
                      projectId: (conversation.projectId ?? input.projectId) as UUID | null | undefined,
                      conversationId,
                      generationRunId,
                      workspaceRoot: effectiveContext?.currentPath,
                      signal: attemptSignal,
                      onProviderRequest: () => this.markJournalCallSent(journalState),
                      onProviderExchange: (exchange) =>
                        this.recordSystemOneDecision(conversationTrace?.id, generationRunId, journalState.call?.id ?? null, systemOneDecisionCounter, exchange),
                      onInputRequest: async (pending) => {
                        if (!this.systemOneCheckpoints) throw new Error('System One checkpoint service is unavailable');
                        const { abortSignal: _abortSignal, systemOneResume: _resume, ...startInput } = input;
                        const saved = await this.systemOneCheckpoints.suspend({
                          runId: generationRunId,
                          ownerId: authorIdentity.authorId as UUID,
                          pending,
                          startInput: { ...startInput, conversationId, generationRunId },
                        });
                        this.streamIdlePauseTracker.enter(generationRunId);
                        return saved;
                      },
                      awaitInput: async () => {
                        try {
                          if (!this.systemOneCheckpoints) throw new Error('System One checkpoint service is unavailable');
                          return await this.systemOneCheckpoints.waitForResume(generationRunId, attemptSignal);
                        } finally {
                          this.streamIdlePauseTracker.exit(generationRunId);
                        }
                      },
                      onToolLifecycle: async (event) => {
                        if (!conversationTrace) return;
                        // Bookkeeping — must never abort the run on a trace-write failure.
                        try {
                          await this.executionTraces?.appendExecutionEvent(conversationTrace.id, {
                            type: `tool.${event.phase}`,
                            source: 'tool',
                            toolCallId: event.toolCallId,
                            modelCallId: journalState.call?.id ?? null,
                            idempotencyKey: `system-one:${generationRunId}:${event.toolCallId}:${event.phase}`,
                            payload: { toolName: event.toolName, status: event.status, errorCode: event.errorCode },
                          });
                        } catch (error) {
                          this.logger.warn(`System One tool-lifecycle trace write failed (non-fatal): ${this.errorMessage(error)}`);
                        }
                      },
                      resume: input.systemOneResume,
                    })
                  : this.aiContract.generateStream({
                      userProfileId: privateMemoryPrincipal,
                      agent: { ...agent, systemPrompt, fallbackModels: [] },
                      userSettings,
                      parsedPrompt,
                      history: backendContext.history,
                      model: entry.entity,
                      context: effectiveContext,
                      memoryContext,
                      knowledgeContext: linkedKnowledgeContext,
                      conversationContext: conversationContextWithHandoff,
                      sessionContext: sessionContext ?? undefined,
                      guideContext,
                      projectId: conversation.projectId ?? input.projectId,
                      abortSignal: attemptSignal,
                      modelCallId: journalState.call?.id,
                      generationRunId,
                      onProviderRequest: () => this.markJournalCallSent(journalState),
                      conversationId,
                      agentId: input.agentId,
                      traceId: conversationTrace?.id,
                      onContextReady: (contextSnapshot) =>
                        this.captureConversationTraceContext(
                          conversationTrace?.id,
                          contextSnapshot,
                          { ...input, context: effectiveContext },
                          memoryContext,
                          linkedKnowledgeContext,
                          resolvedPrompt,
                        ),
                    });
            }

            yield { type: 'generation-progress', phase: 'waiting-provider' };
            const guardedStream = withStreamIdleTimeout(resultStream as AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown>, {
              backend: entryName,
              timeoutMs: userSettings.defaultTimeout,
              onTimeout: () => attemptController.abort(),
              isPaused: () =>
                this.acpUserPromptCoordinator.hasPending(generationRunId) ||
                this.streamIdlePauseTracker.isPaused(generationRunId) ||
                (this.subagentDialogueCoordinator?.hasPending(generationRunId) ?? false),
            });
            completedGeneration = yield* this.streamCollector.forward(
              guardedStream,
              async (chunk) => {
                observedMetrics.capture(chunk);
                observedStreamParts.push(chunk as StoredStreamPart);
                await journalState.buffer?.append(chunk);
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
            // A native command belongs to the selected ACP session/provider. Another
            // backend cannot silently reinterpret that protocol input as an ordinary prompt.
            const canRetry =
              input.commandOrigin !== 'acp-native' &&
              !input.abortSignal?.aborted &&
              !this.isAbortError(error) &&
              nextEntry !== undefined &&
              this.isRetryableError(error, entry.type);
            if (canRetry && nextEntry) {
              continuationState = this.fallbackContinuation.mergeAttempt(continuationState, partialText, partialStreamParts, {
                name: entryName,
                type: entry.type,
                reason: this.errorMessage(error),
              });
              this.acpUserPromptCoordinator.cancelPending(generationRunId);
              this.subagentDialogueCoordinator?.cancelAll(generationRunId, 'cancelled');
              const mergedParts = continuationState.partialStreamParts;
              const hadToolActivity = mergedParts.some((part) => part.type === 'tool-call' || part.type === 'tool-result' || part.type === 'tool-error');
              const fallbackEvent = {
                type: 'provider-fallback' as const,
                from: entryName,
                to: this.getExecutionEntryName(nextEntry),
                providerType: nextEntry.type,
                reason: this.errorMessage(error),
                hadToolActivity,
                continuationPartsCount: mergedParts.length,
              };
              fallbackEvents.push(fallbackEvent);
              if (conversationTrace) {
                await this.executionTraces?.appendExecutionEvent(conversationTrace.id, {
                  type: 'model.continuation_handoff',
                  source: 'model',
                  modelCallId: journalState.call?.id ?? null,
                  idempotencyKey: `model-continuation-handoff:${generationRunId}:${index + 1}`,
                  payload: {
                    from: entryName,
                    to: fallbackEvent.to,
                    providerType: nextEntry.type,
                    partialTextLength: continuationState.partialText.length,
                    streamPartsCount: mergedParts.length,
                    hadToolActivity,
                  },
                });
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

            throw error;
          }
        }
      } finally {
        if (input.warmSessionId && warmConnection) {
          this.acpWarmSession.releaseAcquire(input.warmSessionId);
        }
        this.streamIdlePauseTracker.clear(generationRunId);
      }

      const generation = this.resolvePersistedGeneration(completedGeneration, partialText, partialStreamParts, continuationState);
      if (generation) generation.streamParts = mergePersistableStreamParts(observedStreamParts);
      if (!generation) {
        throw lastError instanceof Error ? lastError : new Error(`All execution backends failed for agent ${agent.id}`);
      }
      generation.providerMetadata = {
        ...(generation.providerMetadata ?? {}),
        lilkaGenerationMetrics: observedMetrics.result(generation.providerMetadata?.lilkaGenerationMetrics),
        agent: { id: agent.id, name: agent.name },
      };
      yield { type: 'generation-progress', phase: 'finalizing' };
      const citationValidation = this.knowledgeContext?.validateResponse?.(preparedKnowledge, generation.text);
      if (citationValidation && (citationValidation.valid.length || citationValidation.invalid.length)) {
        generation.providerMetadata = {
          ...(generation.providerMetadata ?? {}),
          knowledgeCitations: { valid: citationValidation.valid, invalid: citationValidation.invalid },
        };
        if (citationValidation.warning) {
          const warning = { type: 'text-delta' as const, text: citationValidation.warning };
          generation.text += warning.text;
          generation.streamParts.push(warning);
          await journalState.buffer?.append(warning);
          yield warning;
        }
      }
      if (fallbackEvents.length > 0) {
        generation.providerMetadata = { ...(generation.providerMetadata ?? {}), fallbackEvents };
      }
      await journalState.buffer?.flush();

      // Use the model that actually ran for cost calculation, falling back to agent.model for legacy path
      const costModel = resolveGenerationCostModel(usedModelEntity ?? agent.model, agent.generationModel, generation.providerMetadata);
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

      const assistantMessage = await this.messagesRepository.createAssistantConversationMessage(
        conversationId,
        generation,
        activeAccountId as UUID | null,
        generationRunId,
      );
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
        void (async () => {
          try {
            const allMessages = await this.messagesRepository.findHistoryByConversationId(conversationId as UUID);
            await this.moduleRef.get(HarnessCheckpointService, { strict: false }).conversationCompleted({
              projectId: checkpointProjectId,
              conversationId,
              title: conversation.title,
              kind: conversation.kind,
              surface: conversation.surface,
              targetRef: conversation.targetId ?? null,
              targetName: conversation.targetName ?? null,
              pinned: conversation.pinned ?? false,
              messages: allMessages,
              occurredAt: assistantMessage.persistedAt ?? new Date(),
            });
          } catch {
            // Journal writes are best-effort and must never affect generation.
          }
        })();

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
        await this.executionTraces?.closeExecution(conversationTrace.id, this.isAbortError(error) ? 'cancelled' : 'failed', { error }).catch(() => undefined);
      }
      const interruptionParts: StoredStreamPart[] = [
        ...continuationState.partialStreamParts,
        ...partialStreamParts,
        ...(!partialText && !continuationState.partialText ? [{ type: 'error' as const, error: this.errorMessage(error) }] : []),
      ];
      const interruptedText = `${continuationState.partialText}${partialText}`;
      const interruptedGeneration = this.resolvePersistedGeneration(undefined, interruptedText || this.errorMessage(error), interruptionParts);
      if (!assistantPersisted && resolvedConversationId && interruptedGeneration) {
        interruptedGeneration.providerMetadata = { ...interruptedGeneration.providerMetadata, lilkaGenerationMetrics: observedMetrics.result() };
        const failedMessage = await this.messagesRepository.createAssistantConversationMessage(
          resolvedConversationId,
          interruptedGeneration,
          activeAccountId as UUID | null,
        );
        await this.messagesRepository.updateMessage(failedMessage.id, {
          lifecycleStatus: this.isAbortError(error) ? 'cancelled' : 'failed',
          ...(this.isAbortError(error) ? { cancelledAt: new Date(), completedAt: null } : { failedAt: new Date(), completedAt: null }),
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
      chunk.type === 'tool-call' ||
      chunk.type === 'tool-result' ||
      chunk.type === 'tool-error' ||
      chunk.type === 'acp-user-prompt' ||
      chunk.type === 'acp-user-prompt-resolved'
    );
  }

  private resolvePersistedGeneration(
    completed: AssistantGenerationResult | undefined,
    partialText: string,
    partialStreamParts: StoredStreamPart[],
    continuation?: { partialText: string; partialStreamParts: StoredStreamPart[] },
  ): AssistantGenerationResult | undefined {
    // The completed result summarizes this attempt's deltas; it is not another
    // response to append. Only failed attempts belong before the final attempt.
    const attemptParts = completed?.streamParts?.length ? completed.streamParts : partialStreamParts;
    const streamParts = mergePersistableStreamParts([...(continuation?.partialStreamParts ?? []), ...attemptParts]);
    const text = `${continuation?.partialText ?? ''}${completed?.text || partialText}`;
    // A completed attempt is a real outcome, not a failure — even when it produced
    // no visible text. System 1 terminals (e.g. a `blocked` end, or a `completed`
    // that selected an empty default response) legitimately finish with empty text
    // and no persistable parts. Returning `undefined` here made the caller treat
    // that as "all execution backends failed", masking a successful (if empty) run.
    if (completed) {
      return {
        text,
        streamParts,
        usage: completed.usage,
        finishReason: completed.finishReason,
        providerMetadata: completed.providerMetadata,
      };
    }
    if (!text.trim() && streamParts.length === 0) return undefined;
    return { text, streamParts };
  }

  private interruptionCode(error: unknown): 'stream_idle_timeout' | 'provider_connection_lost' | 'fallback_exhausted' | 'internal_error' {
    if (error instanceof StreamIdleTimeoutError) return 'stream_idle_timeout';
    const message = this.errorMessage(error).toLowerCase();
    if (isInternalPersistenceError(message)) return 'internal_error';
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

  private requireSystemOneChat(): SystemOneChatPort {
    if (!this.systemOneChat) throw new Error('System One chat adapter is unavailable');
    return this.systemOneChat;
  }

  private requireDecisionGraph(graph: DecisionGraphV1 | undefined): DecisionGraphV1 {
    if (!graph) throw new Error('SYSTEM_ONE_GRAPH_MISSING');
    return graph;
  }

  private isRetryableError(error: unknown, backendType: 'acp' | 'model'): boolean {
    if (error instanceof StreamIdleTimeoutError) return true;
    if (this.isAbortError(error)) return false;
    // The configured execution sequence is the explicit recovery policy for both backends.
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
        return part.name || part.path ? `[Arquivo: ${part.name ?? part.path}${part.path ? ` · ${part.path}` : ''}]` : '';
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

  /**
   * Records EACH System 1 provider exchange (one per model decision) as a distinct,
   * ordered `model.decision` trace event so the Activity timeline renders every step of
   * the loop instead of a single overwritten context snapshot. Only completed exchanges
   * (those carrying a `response` or an `error`) become rows; the pre-request notification
   * (`{ request }` only) is ignored so a single decision yields exactly one row. A
   * per-decision idempotencyKey (incrementing index) keeps multiple decisions in one run
   * from being deduplicated. Secrets are redacted by `appendExecutionEvent` itself.
   */
  private async recordSystemOneDecision(
    traceId: string | undefined,
    generationRunId: UUID,
    modelCallId: string | null,
    counter: { completed: number },
    exchange: { request: unknown; response?: unknown; error?: string },
  ): Promise<void> {
    if (!traceId || !this.executionTraces) return;
    // The adapter fires `{ request }` before the call and `{ request, response|error }`
    // after. Emit a row only for the resolved decision so N decisions produce N rows.
    if (exchange.response === undefined && exchange.error === undefined) return;
    const index = counter.completed++;
    // Recording a decision is BOOKKEEPING. It must never abort the generation:
    // this callback is awaited inside the System 1 provider exchange, so a
    // trace-write failure (e.g. a transient SQLite transaction collision like
    // "cannot commit - no transaction is active") would otherwise turn a
    // successful model decision into a failed run. Swallow and log instead.
    try {
      await this.executionTraces.appendExecutionEvent(traceId, {
        type: 'model.decision',
        source: 'model',
        modelCallId,
        idempotencyKey: `system-one:decision:${generationRunId}:${index}`,
        payload: {
          index,
          request: exchange.request,
          ...(exchange.response !== undefined ? { response: exchange.response } : {}),
          ...(exchange.error !== undefined ? { error: exchange.error } : {}),
        },
      });
    } catch (error) {
      this.logger.warn(`System One decision trace write failed (non-fatal) runId=${generationRunId} index=${index}: ${this.errorMessage(error)}`);
    }
  }

  private async captureConversationTraceContext(
    traceId: string | undefined,
    contextSnapshot: Record<string, unknown>,
    input: { attachments?: LocalAttachmentRef[]; uploadedAttachmentParts?: ParsedUserPrompt[]; context?: WorkspaceContext },
    _memoryContext: import('@/server/lilka/memories/domain/services/memory-context.types').MemoryContextBundle,
    _knowledgeContext: string,
    resolvedPrompt: Awaited<ReturnType<PromptDirectiveResolverService['resolve']>>,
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
          prompt: { original: resolvedPrompt.originalPrompt, effective: resolvedPrompt.prompt },
          ...(resolvedPrompt.appliedCommandProvenance ? { appliedCommand: resolvedPrompt.appliedCommandProvenance } : {}),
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

export function selectConversationSessionContext(input: {
  inherited?: string | null;
  persisted?: string | null;
  hookInstructions?: string | null;
  guideInstructionsLoaded: boolean;
}): string | null {
  if (input.inherited) return input.inherited.trim() || null;
  if (input.guideInstructionsLoaded) return null;
  return input.hookInstructions ?? null;
}
