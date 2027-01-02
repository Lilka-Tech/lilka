import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { assertAgentProjectScope } from '@/server/lilka/agents/domain/agent-project-scope';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { HomeDotAgentsConversationService } from '@/server/lilka/conversations/application/services/home-dotagents-conversation.service';
import { GoalCommandService } from '@/server/lilka/goals/domain/services/goal-command.service';
import { HarnessCheckpointService } from '@/server/lilka/harness/application/services/harness-checkpoint.service';
import type { MemoryContextBundle } from '@/server/lilka/memories/domain/services/memory-context.types';
import { renderMemoryContextBundle } from '@/server/lilka/memories/domain/services/memory-context.types';
import { resolvePrivateMemoryPrincipal } from '@/server/lilka/memories/domain/services/private-memory-principal';
import { ContextSourceOwner } from '@/server/lilka/messages/domain/services/context-source-owner';
import { ContextCheckpointService } from '@/server/lilka/messages/journal/application/services/context-checkpoint.service';
import { ExecutionJournalService, StepUsageAccumulator } from '@/server/lilka/messages/journal/application/services/execution-journal.service';
import { ExecutionTraceService } from '@/server/lilka/messages/journal/application/services/execution-trace.service';
import { DEFAULT_JOURNAL_PART_MAX_BYTES, JournalPartBuffer } from '@/server/lilka/messages/journal/application/services/journal-part-buffer';
import type { ContextCheckpointEntity } from '@/server/lilka/messages/journal/domain/entities/context-checkpoint.entity';
import type { ExecutionModelCallEntity } from '@/server/lilka/messages/journal/domain/entities/execution-model-call.entity';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { RemoteGitBranchService } from '@/server/lilka/projects/remote-branches/domain/services/remote-git-branch.service';
import { WorktreeService } from '@/server/lilka/projects/worktrees/domain/services/worktree.service';
import { workBrowserStreamJournal } from '@/server/lilka/tools/application/services/work-browser-stream-journal.context';
import { pruneStreamChunk } from '@/server/lilka/tools/domain/services/tool-output-pruner';
import { IdleTimerRegistryContract } from '@/server/lilka/triggers/domain/contracts/idle-timer-registry.contract';
import { FireEventTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/fire-event-trigger.use-case';
import { resolveAuthorIdentity } from '@/server/lilka/user-settings/domain/services/author-identity.resolver';
import { isSystemOneCognitiveKind } from '@/server/shared/enums/agents/agent-cognitive-kind.enum';
import { RateLimitSwitchPolicy } from '@/server/shared/enums/ai/rate-limit-switch-policy.enum';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { resolveGenerationCostModel } from '@/server/shared/helpers/generation-cost-model.helper';
import { mergeHookContexts } from '@/server/shared/helpers/hook-command-output.helper';
import { StreamCapacityError, StreamRunRetention } from '@/server/shared/helpers/http/stream-resource-budget';
import { journalTranscriptReferenceFromParts } from '@/server/shared/helpers/journal-transcript-reference';
import { LanguageModelUsageHelper } from '@/server/shared/helpers/language-model-usage.helper';
import { findLocalResourceError } from '@/server/shared/helpers/local-resource-error';
import { buildGenerationContinuationPrompt, type GenerationContinuationReason } from '@/server/shared/prompts/generation-continuation.prompt';
import { AgentIoProfileSchema } from '@/server/shared/specialized-agents/agent-io-profile.schema';
import { acceptSpecializedOutputForConsumer } from '@/server/shared/specialized-agents/specialized-output-consumer';
import { applySpecializedMaterializationToGeneration } from '@/server/shared/specialized-agents/specialized-run-materialization';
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
import { type AcpPermittedMcp, AcpStreamPort } from '../contracts/acp-stream.port';
import { AgentContract } from '../contracts/agent.contract';
import { AiContract } from '../contracts/ai.contract';
import { ConversationContract } from '../contracts/conversation.contract';
import { type CapturedConversationContextPlan, ConversationContextHookContract } from '../contracts/conversation-context-hook.contract';
import { DecisionExplorationStreamPort } from '../contracts/decision-exploration-stream.port';
import { KnowledgeContextContract } from '../contracts/knowledge-context.contract';
import { MemoryContextContract } from '../contracts/memory-context.contract';
import { UserSettingsContract } from '../contracts/user-settings.contract';
import type { MessageEntity } from '../entities/message.entity';
import { MessagesRepository } from '../repositories/messages.repository';
import { AcpUserPromptCoordinator } from '../services/acp-user-prompt-coordinator.service';
import { AcpWarmSessionService } from '../services/acp-warm-session.service';
import { AgentCapabilityResolverService } from '../services/agent-capability-resolver.service';
import { applyHookModelOverride, applyModelOverride, resolveAgentExecutionEntries } from '../services/agent-execution-sequence';
import { AssistantStreamCollectorService } from '../services/assistant-stream-collector.service';
import { explicitSkillDelivery } from '../services/capability-context';
import { resolveEffectiveContextWindow } from '../services/context-window-policy';
import {
  classifyConversationTransitionKind,
  decideConversationEngineTransition,
  isRateLimitError,
  resolveEffectiveRateLimitPolicy,
} from '../services/conversation-engine-transition.policy';
import { ExecutionTargetResolverService } from '../services/execution-target-resolver.service';
import { FallbackContinuationService, type FallbackContinuationState } from '../services/fallback-continuation.service';
import { FreeResourceReadinessService } from '../services/free-resource-readiness.service';
import { fullPersistenceRecovery } from '../services/full-persistence-recovery';
import { isHookConfigurationError } from '../services/hook-configuration-error';
import {
  type InstructionBlock,
  knowledgeInstructionBlock,
  memoryInstructionBlocks,
  projectInstructionsInstructionBlock,
} from '../services/instruction-context';
import { isInternalPersistenceError } from '../services/internal-persistence-error';
import { JournalTranscriptRetention, retainTranscriptValue } from '../services/journal-transcript-retention';
import { type JournalTranscriptOwner, JournalTranscriptSourceService } from '../services/journal-transcript-source.service';
import { LocalAttachmentResolverService } from '../services/local-attachment-resolver.service';
import { ObservedGenerationMetrics } from '../services/observed-generation-metrics';
import { PromptDirectiveResolverService } from '../services/prompt-directive-resolver.service';
import { StableAgentLifecycle } from '../services/stable-agent-lifecycle';
import { StreamIdlePauseTracker } from '../services/stream-idle-pause-tracker.service';
import {
  isLocalOrLoopbackProvider,
  resolveFirstChunkTimeoutMs,
  routerStreamIdleTimeout,
  StreamIdleTimeoutError,
  withStreamIdleTimeout,
} from '../services/stream-idle-timeout';
import { isEphemeralStreamPartType, isNonJournaledStreamPartType, mergePersistableStreamParts, narrativePartText } from '../services/stream-part-coalescence';
import { SubagentDialogueCoordinator } from '../services/subagent-dialogue-coordinator.service';
import {
  computeTransientRetryDelayMs,
  isTransientStreamTransportError,
  MAX_TRANSIENT_SAME_MODEL_RETRIES,
  sleepWithAbort,
} from '../services/transient-stream-retry.helper';
import { UserPromptParserService } from '../services/user-prompt-parser.service';
import type { StartConversationGenerationInput } from '../types/closed-conversation-execution.types';
import { PrepareConversationContextUseCase } from './prepare-conversation-context.use-case';

type DeliveryRecoveryContext = {
  version: 1;
  parsedPrompt: ParsedUserPrompt[];
  capturedContextPlan: CapturedConversationContextPlan | null;
  sessionContext: string | null;
};

type DirectiveResolution = Awaited<ReturnType<PromptDirectiveResolverService['resolve']>>;

function shouldEmitRunLifecycleBoundary(input: {
  trigger: 'conversation' | 'child' | 'manual' | 'schedule' | 'event' | 'goal';
  parentRunId?: string;
  userMessageCount: number;
}): boolean {
  if (input.parentRunId || input.trigger !== 'conversation') return true;
  // Interactive multi-turn chat: emit `boundary: 'run'` only on the opening turn (for
  // session_start & initial titling) and single-shot runs; follow-up turns emit only
  // `boundary: 'turn'` so `session_end` hooks do not fire on every chat turn.
  return input.userMessageCount <= 1;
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
    @Optional() private readonly contextHookPlanSlot?: never,
    @Optional()
    private readonly subagentDialogueCoordinator?: SubagentDialogueCoordinator,
    @Optional() private readonly removedContextSelectionSlot?: never,
    @Optional() private readonly removedTelemetrySlot?: never,
    @Optional() private readonly freeReadiness?: FreeResourceReadinessService,
    @Optional() private readonly transcriptSources?: JournalTranscriptSourceService,
    @Optional() private readonly goalCommand?: GoalCommandService,
    @Optional() private readonly remoteGitBranches?: RemoteGitBranchService,
    @Optional() private readonly decisionExplorationStream?: DecisionExplorationStreamPort,
    @Optional() private readonly executionTargetResolver?: ExecutionTargetResolverService,
  ) {}

  private withTurnHookConversationContext(base?: string, turnHook?: string | null): string | undefined {
    const merged = mergeHookContexts([base ?? '', turnHook ?? ''].filter(Boolean));
    return merged || undefined;
  }

  private async validateDeliveryResume(input: StartConversationGenerationInput, borrowedOwner?: ContextSourceOwner) {
    const owner = borrowedOwner ?? new ContextSourceOwner();
    try {
      return await this.validateDeliveryResumeOwned(input, owner);
    } finally {
      if (!borrowedOwner) owner.close();
    }
  }

  private async validateDeliveryResumeOwned(input: StartConversationGenerationInput, owner: ContextSourceOwner) {
    if (!input.resumeUserMessageId) {
      if (input.deliveryRecovery) throw new BadRequestException('SUBAGENT_RESUME_MESSAGE_REQUIRED');
      return undefined;
    }
    const user = await this.messagesRepository.findContextMessageById(input.resumeUserMessageId, owner);
    const settings = await this.userSettingsService.getOrCreateDefault();
    if (input.accountUserId && input.accountUserId !== (settings.activeAccountId ?? settings.id)) throw new BadRequestException('SUBAGENT_PRINCIPAL_CHANGED');
    const identity = resolveAuthorIdentity(settings);
    const provenance = user.providerMetadata?.conversationMessage as StartConversationGenerationInput['conversationMessage'];
    const content =
      typeof user.content === 'string' ? user.content : user.content.flatMap((part) => (part.type === 'text' && 'text' in part ? [part.text] : [])).join('');
    if (
      !input.conversationId ||
      user.conversationId !== input.conversationId ||
      user.role !== MessageRole.USER ||
      user.actorUserId !== identity.authorId ||
      !input.conversationMessage ||
      !provenance ||
      provenance.targetConversationId !== input.conversationId ||
      content !== input.userPrompt.trim() ||
      provenance.message !== content ||
      Object.entries(input.conversationMessage).some(([key, value]) => provenance[key as keyof typeof provenance] !== value) ||
      input.editFromMessageId ||
      input.commandId ||
      input.attachments?.length ||
      input.uploadedAttachmentParts?.length
    ) {
      throw new BadRequestException('SUBAGENT_RESUME_MESSAGE_MISMATCH');
    }
    const snapshot = user.providerMetadata?.subagentRecoveryContext as DeliveryRecoveryContext | undefined;
    // An interrupted hook may already have produced effects. Without its completed
    // snapshot recovery needs reconciliation, never a second hook execution.
    if (input.deliveryRecovery && (snapshot?.version !== 1 || !Array.isArray(snapshot.parsedPrompt))) {
      throw new BadRequestException('SUBAGENT_RETRY_CONTEXT_REQUIRES_RECONCILIATION');
    }
    if (!(await this.messagesRepository.hasActiveContextMessage(input.conversationId, user.id)))
      throw new BadRequestException('SUBAGENT_RESUME_CONTEXT_ANCHOR_MISSING');
    return user;
  }

  async *execute(input: StartConversationGenerationInput): AsyncGenerator<MessageStreamChunk, string, unknown> {
    let agent = await this.agentService.queryAgentById(input.agentId);
    if (input.subagentExecutionContext) {
      const inherited = input.subagentExecutionContext;
      if ((inherited.currentDepth ?? 1) >= (inherited.maxDepth ?? 3)) throw new BadRequestException('SUBAGENT_MAX_DEPTH');
      const entries = applyModelOverride(resolveAgentExecutionEntries(agent), input.modelOverride);
      if (!isSystemOneCognitiveKind(agent) && entries[0]?.type !== 'model') throw new BadRequestException('SUBAGENT_NATIVE_ENGINE_REQUIRED');
      if (isSystemOneCognitiveKind(agent) && entries.length > 0 && entries[0]?.type !== 'model')
        throw new BadRequestException('SUBAGENT_NATIVE_ENGINE_REQUIRED');
      if (entries.some((entry) => inherited.ancestorDeniedEngines?.some((denied) => denied.kind === entry.type && denied.id === entry.id)))
        throw new BadRequestException('SUBAGENT_ANCESTOR_ENGINE_DENIED');
    }
    const inheritedEngineAgentId = input.hookEngineSourceAgentId ?? input.compressionSourceAgentId;
    if (inheritedEngineAgentId) {
      if (input.lifecycleTrigger !== 'child' || !input.hookActionPath?.length) throw new BadRequestException('Engine inheritance requires a delegated Hook');
      const source = await this.agentService.queryAgentById(inheritedEngineAgentId);
      assertAgentProjectScope(source, input.projectId);
      const parent = input.parentConversationId ? await this.conversationService.queryById(input.parentConversationId) : null;
      if (parent && (parent.projectId ?? null) !== (input.projectId ?? null))
        throw new BadRequestException('Hook engine source conversation belongs to another project');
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
        acpOptions: source.lilkaFreeRouting ? null : { ...(source.acpOptions ?? {}), ...(parent?.acpOptions ?? {}) },
      };
    }
    const scopedInput: StartConversationGenerationInput & {
      generationRunId: UUID;
    } = {
      ...input,
      generationRunId: input.generationRunId ?? (randomUUID() as UUID),
    };
    await this.validateDeliveryResume(scopedInput);
    // Lifecycle hooks need the persisted identity even on the first message of a new chat.
    // Authorize before creating the conversation or executing any hook.
    if (this.stableLifecycle) {
      const existing = scopedInput.conversationId ? await this.conversationService.queryById(scopedInput.conversationId) : null;
      if (existing && scopedInput.projectId !== undefined && scopedInput.projectId !== existing.projectId) {
        throw new BadRequestException('A conversa pertence a outro projeto.');
      }
      assertAgentProjectScope(agent, existing ? existing.projectId : scopedInput.projectId);
      if (!scopedInput.conversationId) {
        scopedInput.conversationId = await this.resolveConversationId({
          ...scopedInput,
          targetName: agent.name,
        });
        yield {
          type: 'conversation-created',
          conversationId: scopedInput.conversationId,
        };
      }
    }
    const stream = this.executeForAgent(scopedInput, agent, []);
    if (!this.stableLifecycle || input.deliveryRecovery) return yield* stream;
    const lifecycleProjectId =
      input.projectId ??
      (scopedInput.conversationId ? ((await this.conversationService.queryById(scopedInput.conversationId)).projectId ?? undefined) : undefined) ??
      agent.scopeProjectId ??
      undefined;
    const trigger = input.lifecycleTrigger ?? 'conversation';
    const userMessageCount = await this.countUserMessages(scopedInput.conversationId, scopedInput.resumeUserMessageId, scopedInput.continueGeneration);
    const lifecycleScope = {
      runId: scopedInput.generationRunId,
      agentId: agent.id,
      projectId: lifecycleProjectId,
      userId: input.accountUserId,
      actionPath: input.hookActionPath,
      conversationId: scopedInput.conversationId,
      userMessageCount,
    };
    const turn = this.stableLifecycle.executeStream(
      {
        boundary: 'turn',
        operationId: scopedInput.generationRunId,
        planRevision: 0,
        ...lifecycleScope,
        parentRunId: input.parentRunId,
        trigger,
        signal: input.abortSignal,
      },
      stream,
    );
    if (
      !shouldEmitRunLifecycleBoundary({
        trigger,
        parentRunId: input.parentRunId,
        userMessageCount,
      })
    ) {
      return yield* turn as AsyncGenerator<MessageStreamChunk, string, unknown>;
    }
    const run = this.stableLifecycle.executeStream(
      {
        boundary: 'run',
        operationId: scopedInput.generationRunId,
        planRevision: 0,
        ...lifecycleScope,
        parentRunId: input.parentRunId,
        trigger,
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
    const contextOwner = new ContextSourceOwner();
    try {
      return yield* this.executeForAgentOwned(input, agent, observedStreamParts, contextOwner);
    } finally {
      contextOwner.close();
    }
  }

  private async *executeForAgentOwned(
    input: Parameters<GenerateConversationStreamUseCase['execute']>[0],
    initialAgent: Awaited<ReturnType<AgentContract['queryAgentById']>>,
    observedStreamParts: StoredStreamPart[],
    contextOwner: ContextSourceOwner,
  ): AsyncGenerator<MessageStreamChunk, string, unknown> {
    let agent = initialAgent;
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
    const runRetention = new StreamRunRetention();
    const transcriptRetention = this.transcriptSources && this.executionJournal ? new JournalTranscriptRetention() : undefined;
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
    const journalState: {
      call: ExecutionModelCallEntity | null;
      buffer: JournalPartBuffer | null;
    } = { call: null, buffer: null };
    let assistantPersisted = false;
    let primaryFailure: unknown;
    /** Tracks the model entity that was actually used for cost calculation (ISSUE 1). */
    let usedModelEntity: ModelEntity | null | undefined;
    let completedGeneration: AssistantGenerationResult | undefined;
    let continuationState: FallbackContinuationState = this.fallbackContinuation.createEmpty();
    let attemptStepUsage = new StepUsageAccumulator();

    const existingConversation = input.conversationId ? await this.conversationService.queryById(input.conversationId) : null;
    if (existingConversation && input.projectId !== undefined && input.projectId !== existingConversation.projectId) {
      throw new BadRequestException('A conversa pertence a outro projeto.');
    }
    assertAgentProjectScope(agent, existingConversation ? existingConversation.projectId : input.projectId);
    const effectiveAgentModel = input.modelOverride ?? agent.model;
    this.logger.info(
      `Loaded agent for conversation message stream: ${JSON.stringify({ conversationId: input.conversationId, agentId: input.agentId, model: effectiveAgentModel?.name })}`,
    );

    const conversationId = await this.resolveConversationId({
      ...input,
      targetName: agent.name,
    });
    resolvedConversationId = conversationId;
    if (!input.conversationId) {
      yield { type: 'conversation-created', conversationId };
    }
    yield { type: 'generation-progress', phase: 'preparing' };
    const conversation = await this.conversationService.touch(conversationId);
    const projectId = conversation.projectId ?? input.projectId;
    const generationRunId: UUID = input.generationRunId ?? (randomUUID() as UUID);
    const activeRemoteBranchSession = await this.remoteGitBranches?.getActiveSessionByOwner('conversation', conversationId);
    let workspacePath = activeRemoteBranchSession?.checkoutPath
      ? activeRemoteBranchSession.checkoutPath
      : conversation.workspaceSelection
        ? await this.worktrees?.resolveExecutionPath('conversation', conversationId, conversation.workspaceSelection)
        : null;
    let isRemoteOnlyProject = false;
    if (projectId && !workspacePath && this.worktrees) {
      try {
        const workspace = await this.worktrees.listProjectWorktrees(projectId);
        // An unversioned project still has a server-owned execution root. Do not
        // accept currentPath from the client or silently pick a Git checkout.
        if (!workspace.repositories.length) workspacePath = workspace.workspacePath;
      } catch (error) {
        if (error instanceof Error && error.message.includes('Projeto sem pasta local configurada')) {
          isRemoteOnlyProject = true;
        } else {
          throw error;
        }
      }
    }
    if (projectId && conversation.kind !== ConversationKind.AGENCY && !workspacePath && !isRemoteOnlyProject) {
      throw new Error('Escolha um checkout ou worktree para esta conversa antes de executar o agente.');
    }
    const effectiveContext = workspacePath ? { ...input.context, currentPath: workspacePath } : input.context;

    // Reset idle timers on every chat message (not agency/task executions)
    if (conversation.kind !== ConversationKind.AGENCY) {
      this.resetIdleTimers(projectId);
    }

    const isContinuation = Boolean(input.continueGeneration);
    const [directivePrompt, goalCommandResolution, attachmentParts, userSettings] = await Promise.all([
      isContinuation
        ? Promise.resolve<DirectiveResolution>({
            originalPrompt: '',
            prompt: '',
            parts: [],
            explicitSkills: [],
            fileMentions: [],
          })
        : this.promptDirectiveResolver.resolve(
            input.userPrompt,
            (conversation.projectId ?? input.projectId) as UUID | null | undefined,
            input.commandId,
            input.commandOrigin,
            ...(input.commandName !== undefined ? ([input.commandName] as [string]) : []),
          ),
      !isContinuation && this.goalCommand
        ? this.goalCommand.resolve({
            prompt: input.userPrompt,
            conversationId,
            conversationKind: conversation.kind,
            projectId: conversation.projectId ?? input.projectId ?? null,
            runId: generationRunId,
            hasExplicitCommand: Boolean(input.commandId || input.commandOrigin || input.deliveryRecovery || input.resumeUserMessageId),
          })
        : Promise.resolve(null),
      isContinuation ? Promise.resolve([]) : this.localAttachmentResolver.resolve(input.attachments ?? [], effectiveAgentModel),
      this.userSettingsService.getOrCreateDefault(),
    ]);
    let resolvedPrompt: DirectiveResolution = goalCommandResolution
      ? {
          originalPrompt: input.userPrompt,
          prompt: goalCommandResolution.prompt,
          parts: [],
          explicitSkills: [],
          fileMentions: [],
        }
      : directivePrompt;
    const persistedPrompt = goalCommandResolution?.displayPrompt ?? null;
    const activeAccountId = input.accountUserId ?? userSettings.activeAccountId ?? null;
    const privateMemoryPrincipal = input.accountUserId ?? resolvePrivateMemoryPrincipal(userSettings);
    // Authorship is embedded on the message and frozen at send time: a stable id
    // (account when signed in, otherwise the installation-local id — never null)
    // plus a display name. No avatar/photo is stored.
    const authorIdentity = resolveAuthorIdentity(input.accountUserId ? { ...userSettings, activeAccountId: input.accountUserId } : userSettings);

    const resumedUser = await this.validateDeliveryResume(input, contextOwner);
    const recoverySnapshot = resumedUser?.providerMetadata?.subagentRecoveryContext as DeliveryRecoveryContext | undefined;
    let parsedPrompt: ParsedUserPrompt[] = input.deliveryRecovery
      ? recoverySnapshot!.parsedPrompt
      : [...this.userPromptParser.parse(resolvedPrompt.prompt), ...resolvedPrompt.parts, ...attachmentParts, ...(input.uploadedAttachmentParts ?? [])];
    const persistedPromptParts: ParsedUserPrompt[] = persistedPrompt
      ? [...this.userPromptParser.parse(persistedPrompt), ...attachmentParts, ...(input.uploadedAttachmentParts ?? [])]
      : parsedPrompt;
    let acpPromptPartsPromise: Promise<ParsedUserPrompt[]> | null = null;
    const resolveAcpPrompt = async (): Promise<string> => {
      if (isContinuation || !effectiveAgentModel?.inputModalities?.includes('audio') || !input.attachments?.length) return this.toAcpUserPrompt(parsedPrompt);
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

    const systemPrompt = agent.systemPrompt ?? undefined;

    // Editing a past user message resends an edited prompt: supersede that
    // message and everything after it BEFORE loading active context history so
    // the model never receives stale superseded messages.
    if (input.editFromMessageId && conversationId) {
      try {
        const editAnchor = await this.messagesRepository.findContextMessageById(input.editFromMessageId, contextOwner);
        if (editAnchor.conversationId === conversationId) {
          const superseded = await this.messagesRepository.deleteConversationMessagesFrom(editAnchor);
          this.logger.info(`Edit truncation superseded ${superseded} message(s) from ${input.editFromMessageId} in ${conversationId}`);
          if (superseded > 0 && this.stableLifecycle) {
            await this.stableLifecycle
              .execute(
                {
                  boundary: 'context',
                  operationKind: 'reset',
                  operationId: `session-reset:${conversationId}:${input.editFromMessageId}`,
                  runId: input.generationRunId,
                  planRevision: 0,
                  projectId: input.projectId ?? undefined,
                  agentId: agent.id,
                  agentName: agent.name,
                  conversationId,
                  trigger: input.lifecycleTrigger ?? 'conversation',
                },
                async () => undefined,
              )
              .catch(() => undefined);
          }
        }
      } catch (error) {
        this.logger.warn(
          {
            error: error instanceof Error ? error.message : String(error),
            editFromMessageId: input.editFromMessageId,
          },
          'Edit truncation skipped: anchor message not found',
        );
      }
    }

    const activeContextHistory = await this.messagesRepository.findContextHistoryByConversationId(conversationId, contextOwner);
    const recoveryAnchor = input.resumeUserMessageId ? activeContextHistory.findIndex((message) => message.id === input.resumeUserMessageId) : -1;
    if (input.resumeUserMessageId && recoveryAnchor < 0) throw new BadRequestException('SUBAGENT_RESUME_CONTEXT_ANCHOR_MISSING');
    let history = recoveryAnchor >= 0 ? activeContextHistory.slice(0, recoveryAnchor) : activeContextHistory;
    let continuationUserAnchor: MessageEntity | null = null;
    let continuationTurnContext: string | null = null;
    let continuationMetadata: {
      mode: 'retry_empty' | 'continue_partial';
      messageId: UUID | null;
      runId: string | null;
      reason: GenerationContinuationReason;
    } | null = null;
    let contextCurrentMessageId: UUID | undefined;
    let effectivePromptForHooks = input.userPrompt;

    if (isContinuation) {
      let lastUserIndex = -1;
      for (let i = activeContextHistory.length - 1; i >= 0; i--) {
        if (activeContextHistory[i]?.role === MessageRole.USER) {
          lastUserIndex = i;
          break;
        }
      }
      if (lastUserIndex < 0) throw new BadRequestException('CONVERSATION_NOT_RESUMABLE');
      const lastUserMessage = activeContextHistory[lastUserIndex]!;
      continuationUserAnchor = lastUserMessage;
      const trailingAssistants = activeContextHistory.slice(lastUserIndex + 1).filter((message) => message.role === MessageRole.ASSISTANT);
      const lastTrailingAssistant = trailingAssistants.at(-1);
      if (lastTrailingAssistant?.lifecycleStatus === 'completed') throw new BadRequestException('CONVERSATION_NOT_RESUMABLE');

      const emptyAssistants = trailingAssistants.filter((message) => !hasMeaningfulAssistantOutput(message));
      const meaningfulAssistants = trailingAssistants.filter((message) => hasMeaningfulAssistantOutput(message));
      if (emptyAssistants.length > 0) {
        const emptyIds = emptyAssistants.map((message) => message.id);
        if (this.messagesRepository.supersedeConversationMessages) {
          await this.messagesRepository.supersedeConversationMessages(emptyIds, 'superseded_by_continuation', 'continuation_from_empty');
        } else {
          await this.messagesRepository.markMessagesExcludedFromContext(emptyIds, 'superseded_by_continuation');
        }
      }

      if (meaningfulAssistants.length === 0) {
        history = activeContextHistory.slice(0, lastUserIndex);
        parsedPrompt = await this.recoverParsedPromptFromUserMessage(lastUserMessage, effectiveAgentModel);
        const recoveredText = this.toAcpUserPrompt(parsedPrompt);
        resolvedPrompt = {
          originalPrompt: recoveredText,
          prompt: recoveredText,
          parts: [],
          explicitSkills: [],
          fileMentions: [],
        };
        effectivePromptForHooks = recoveredText;
        contextCurrentMessageId = lastUserMessage.id;
        continuationMetadata = {
          mode: 'retry_empty',
          messageId: lastTrailingAssistant?.id ?? null,
          runId: lastTrailingAssistant?.generationRunId ?? null,
          reason: lastTrailingAssistant?.lifecycleStatus === 'cancelled' ? 'cancelled' : 'failed',
        };
      } else {
        const emptyIdSet = new Set(emptyAssistants.map((message) => message.id));
        history = activeContextHistory.filter((message) => !emptyIdSet.has(message.id));
        const lastPartial = meaningfulAssistants.at(-1)!;
        const reason: GenerationContinuationReason = lastPartial.lifecycleStatus === 'cancelled' ? 'cancelled' : 'failed';
        const continuationPromptText = buildGenerationContinuationPrompt(reason);
        parsedPrompt = [{ type: 'text', text: continuationPromptText }];
        resolvedPrompt = {
          originalPrompt: continuationPromptText,
          prompt: continuationPromptText,
          parts: [],
          explicitSkills: [],
          fileMentions: [],
        };
        effectivePromptForHooks = continuationPromptText;
        contextCurrentMessageId = undefined;
        continuationTurnContext = buildInterruptedTurnContinuationContext(meaningfulAssistants, reason);
        continuationMetadata = {
          mode: 'continue_partial',
          messageId: lastPartial.id,
          runId: lastPartial.generationRunId ?? null,
          reason,
        };
      }
    }

    this.logger.info(
      `Prepared conversation prompt: ${JSON.stringify({
        conversationId,
        parts: parsedPrompt.length,
        directiveParts: resolvedPrompt.parts.length,
        attachmentParts: attachmentParts.length + (input.uploadedAttachmentParts?.length ?? 0),
        continuationMode: continuationMetadata?.mode ?? null,
      })}`,
    );

    let executionContextHistory = history;
    let conversationContext: string | undefined;
    let turnHookContext: string | null = null;
    let sessionContext: string | null = null;
    const capturedContextPlan = input.deliveryRecovery
      ? recoverySnapshot!.capturedContextPlan
      : conversation.kind !== ConversationKind.AGENCY
        ? await this.contextHooks?.capture({
            projectId: projectId ?? undefined,
            agentId: input.agentId,
            conversationId,
            generationRunId,
            cwd: workspacePath ?? undefined,
            prompt: effectivePromptForHooks,
            signal: input.abortSignal,
          })
        : undefined;
    const activeProjectId = conversation.projectId ?? input.projectId ?? null;
    sessionContext = input.deliveryRecovery
      ? recoverySnapshot!.sessionContext
      : selectConversationSessionContext({
          inherited: conversation.parentConversationId ? conversation.sessionContext : null,
          persisted: conversation.sessionContext,
          hookInstructions: capturedContextPlan?.instructions,
        });
    const conversationTrace = await this.executionTraces?.ensureConversationTrace({
      projectId: projectId ?? null,
      principalId: privateMemoryPrincipal,
      conversationId,
      generationRunId,
    });
    const transcriptOwner: JournalTranscriptOwner = {
      ownerKind: 'conversation',
      conversationId,
      generationRunId,
      principalId: privateMemoryPrincipal,
    };
    const resolveJournalTranscript = async () => {
      if (!conversationTrace || !this.transcriptSources) throw new Error('JOURNAL_TRANSCRIPT_SOURCE_UNAVAILABLE');
      await journalState.buffer?.flush();
      return this.transcriptSources.materializeForContext(conversationTrace.id, transcriptOwner, contextOwner, input.abortSignal);
    };
    if (conversationTrace && input.lifecycleTrigger === 'child' && input.hookActionPath?.length) {
      await this.executionTraces?.appendExecutionEvent(conversationTrace.id, {
        type: 'hook.model-run.started',
        source: 'hook',
        idempotencyKey: `hook:model-run:${generationRunId}`,
        occurredAt: new Date(),
        payload: {
          parentRunId: input.parentRunId ?? null,
          actionPath: input.hookActionPath,
        },
      });
    }
    const userMessage =
      resumedUser ??
      continuationUserAnchor ??
      (await this.messagesRepository.createUserConversationMessage(
        conversationId,
        persistedPromptParts,
        authorIdentity.authorId as UUID,
        generationRunId,
        authorIdentity.authorName,
      ));
    if (!isContinuation) {
      contextCurrentMessageId = userMessage.id;
    }
    if (!resumedUser && !isContinuation && (resolvedPrompt.appliedCommandProvenance || input.conversationMessage)) {
      await this.messagesRepository.updateMessage(userMessage.id, {
        providerMetadata: {
          ...(userMessage.providerMetadata ?? {}),
          ...(resolvedPrompt.appliedCommandProvenance
            ? {
                command: resolvedPrompt.appliedCommandProvenance,
                originalPrompt: resolvedPrompt.originalPrompt,
                effectivePrompt: resolvedPrompt.prompt,
              }
            : {}),
          ...(input.conversationMessage ? { conversationMessage: input.conversationMessage } : {}),
        },
      });
    }
    if (!resumedUser && !isContinuation && input.lifecycleTrigger === 'goal') {
      await this.messagesRepository.updateMessage(userMessage.id, {
        providerMetadata: {
          ...(userMessage.providerMetadata ?? {}),
          goalContinuation: { version: 1 },
        },
      });
    }
    if (!isContinuation && input.resumeUserMessageId && !input.deliveryRecovery) {
      const snapshot: DeliveryRecoveryContext = {
        version: 1,
        parsedPrompt,
        capturedContextPlan: capturedContextPlan ?? null,
        sessionContext,
      };
      await this.messagesRepository.updateMessage(userMessage.id, {
        providerMetadata: {
          ...userMessage.providerMetadata,
          subagentRecoveryContext: snapshot,
        },
      });
    }
    if (!isContinuation) {
      await input.onUserMessagePersisted?.({
        messageId: userMessage.id,
        generationRunId,
      });
    }
    const startJournalAttempt = async (backendAttempt: number, providerKind: string, modelId?: string | null, credentialId?: string | null) => {
      if (!conversationTrace || !this.executionJournal) return null;
      const call = await this.executionJournal.startModelCall({
        executionId: conversationTrace.id,
        idempotencyKey: `conversation:${conversationId}:run:${generationRunId}:backend:${backendAttempt}`,
        backendAttempt,
        providerKind,
        modelId: modelId ?? null,
        credentialId: credentialId ?? null,
        phase: backendAttempt === 1 ? 'initial' : 'retry',
      });
      journalState.call = await this.executionJournal.getModelCall(call.id);
      journalState.buffer = new JournalPartBuffer(this.executionJournal, conversationTrace.id, call.id, 16, DEFAULT_JOURNAL_PART_MAX_BYTES, {
        signal: input.abortSignal,
      });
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
          idempotencyKey: isContinuation ? `continuation:${generationRunId}:pre-turn-hook` : `message:${userMessage.id}:pre-turn-hook`,
          occurredAt: new Date(),
          payload: { conversationId, injectedBytes: turnHookContext.length },
        });
      }
    }
    const mentionedTargetEntries = resolvedPrompt.mentionedTargets ?? [];
    if (mentionedTargetEntries.length > 0) {
      const targetLines = mentionedTargetEntries.map(
        (item) => `- ${item.mentionToken} (${item.harnessLabel} · ${item.modelLabel}): target=${JSON.stringify(item.ref)}`,
      );
      const delegationContextBlock = [
        '<lilka-delegation-targets>',
        'O usuário mencionou os destinos de execução abaixo via `@`. Use a tool `delegate_task` passando exatamente o objeto `target` correspondente (ou `list_execution_targets` para descobrir outros) quando precisar delegar tarefas ou orquestrar outro agente/harness (incluindo chamar seu próprio harness como worker isolado).',
        ...targetLines,
        '</lilka-delegation-targets>',
      ].join('\n');
      conversationContext = mergeHookContexts([conversationContext ?? '', delegationContextBlock].filter(Boolean));
    }
    const mentionedEntities = resolvedPrompt.mentionedEntities ?? [];
    if (mentionedEntities.length > 0) {
      const entityLines = mentionedEntities.map((item) => `- ${item.token} (kind=${item.kind}, id=${item.reference})`);
      const entitiesContextBlock = [
        '<lilka-referenced-entities>',
        'O usuário referenciou os recursos do projeto abaixo via `@`:',
        ...entityLines,
        '</lilka-referenced-entities>',
      ].join('\n');
      conversationContext = mergeHookContexts([conversationContext ?? '', entitiesContextBlock].filter(Boolean));
    }
    if (continuationTurnContext) {
      conversationContext = mergeHookContexts([conversationContext ?? '', continuationTurnContext].filter(Boolean));
    }
    const effectiveTurnContext = mergeHookContexts([turnHookContext ?? '', continuationTurnContext ?? ''].filter(Boolean)) || null;
    if (conversationTrace && !isContinuation) {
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
        messages: activeContextHistory.length,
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
      const isPureSystemOne = isSystemOneCognitiveKind(agent) && !input.executionOverride && !input.modelOverride && !input.hookModelOverride;
      const memoryContext: MemoryContextBundle = isPureSystemOne
        ? {}
        : await this.memoryContext.buildContext({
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
      let executionSequence = applyHookModelOverride(applyModelOverride(resolveAgentExecutionEntries(agent), input.modelOverride), input.hookModelOverride);
      const requestedOverride = input.executionOverride !== undefined ? input.executionOverride : (conversation.activeExecutionOverride ?? null);
      if (requestedOverride && this.executionTargetResolver) {
        const resolvedTarget = await this.executionTargetResolver.resolve(requestedOverride);
        const priorOverride = conversation.activeExecutionOverride ?? null;
        if (input.executionOverride !== undefined && JSON.stringify(priorOverride) !== JSON.stringify(requestedOverride)) {
          const priorResolved = priorOverride ? await this.executionTargetResolver.resolve(priorOverride).catch(() => null) : null;
          const decision = decideConversationEngineTransition({
            current: priorResolved?.descriptor ?? null,
            target: resolvedTarget.descriptor,
          });
          if (decision.type === 'reject') {
            throw new BadRequestException(decision.reason);
          }
          if (priorResolved) {
            const transitionKind = classifyConversationTransitionKind(priorResolved.descriptor, resolvedTarget.descriptor);
            await this.conversationService
              .update?.(conversationId, {
                activeExecutionOverride: requestedOverride,
                ...(resolvedTarget.acpOptionsPatch
                  ? {
                      acpOptions: {
                        ...(conversation.acpOptions ?? {}),
                        ...resolvedTarget.acpOptionsPatch,
                      },
                    }
                  : {}),
                appendTransition: {
                  kind: transitionKind,
                  from: priorResolved.displayLabel,
                  to: resolvedTarget.displayLabel,
                  providerType: resolvedTarget.descriptor.kind,
                  reason: decision.type === 'create_with_handoff' || decision.type === 'restart_and_resume' ? decision.reason : undefined,
                },
              })
              .catch(() => undefined);
          } else {
            await this.conversationService
              .update?.(conversationId, {
                activeExecutionOverride: requestedOverride,
                ...(resolvedTarget.acpOptionsPatch
                  ? {
                      acpOptions: {
                        ...(conversation.acpOptions ?? {}),
                        ...resolvedTarget.acpOptionsPatch,
                      },
                    }
                  : {}),
              })
              .catch(() => undefined);
          }
        }
        executionSequence = [...resolvedTarget.entries];
        if (resolvedTarget.acpOptionsPatch) {
          agent = {
            ...agent,
            acpOptions: {
              ...(agent.acpOptions ?? {}),
              ...resolvedTarget.acpOptionsPatch,
            },
          };
        }
      }
      if (input.commandOrigin === 'acp-native' && executionSequence[0]?.type !== 'acp') {
        throw new Error('Comandos nativos exigem o backend ACP selecionado.');
      }
      const runsAsInheritedSystemOne = isPureSystemOne && executionSequence.length === 0;
      if (
        isPureSystemOne &&
        executionSequence.length > 0 &&
        (executionSequence[0].type !== 'model' || executionSequence[0].entity.interactionKind !== 'choice')
      ) {
        throw new BadRequestException('System 1 agents only support choice decision models.');
      }
      if (executionSequence.length === 0 && !runsAsInheritedSystemOne) {
        throw new Error(`Agent ${agent.id} has no execution backend configured`);
      }
      if (runsAsInheritedSystemOne) {
        executionSequence = [
          {
            type: 'model',
            id: 'system1:inherited' as UUID,
            entity: { id: 'system1:inherited', interactionKind: 'choice', name: 'System 1 (default)' },
          } as ResolvedExecutionEntry,
        ];
      }

      const triedOAuthCredentials = new Set<string>();
      const effectiveRateLimitPolicy = resolveEffectiveRateLimitPolicy(userSettings, agent);

      const { skills } = await this.capabilityResolver.resolve(input.agentId, conversation.projectId ?? input.projectId);
      let lastError: unknown;
      let warmConnection: Awaited<ReturnType<AcpWarmSessionService['acquire']>> | undefined;
      continuationState = this.fallbackContinuation.createEmpty();

      let borrowedWarmSessionId: UUID | undefined;
      let sequenceIndex = 0;
      let sameModelRetry = 0;
      let backendAttempt = 0;

      try {
        while (sequenceIndex < executionSequence.length) {
          const entry = executionSequence[sequenceIndex]!;
          backendAttempt += 1;
          partialText = '';
          partialStreamParts.length = 0;
          attemptStepUsage = new StepUsageAccumulator();

          const nextEntry = sequenceIndex < executionSequence.length - 1 ? executionSequence[sequenceIndex + 1] : undefined;
          const entryName = this.getExecutionEntryName(entry);
          const attemptController = new AbortController();
          const attemptSignal = input.abortSignal ? AbortSignal.any([input.abortSignal, attemptController.signal]) : attemptController.signal;
          const continuationHandoff = this.fallbackContinuation.toHandoff(continuationState);

          try {
            await startJournalAttempt(
              backendAttempt,
              entry.type,
              entry.type === 'model' ? entry.entity.id : entry.entity.name,
              entry.type === 'model' ? (entry.entity.credentialId ?? null) : null,
            );

            if (entry.type === 'acp') {
              if (input.warmSessionId) {
                try {
                  warmConnection = await this.acpWarmSession.acquire(input.warmSessionId, {
                    projectId: projectId ?? null,
                    conversationId,
                    agentId: agent.id,
                    workspaceCwd: effectiveContext?.currentPath,
                  });
                  borrowedWarmSessionId = input.warmSessionId;
                } catch (error) {
                  this.logger.warn(`ACP warm session unavailable: ${this.errorMessage(error)}`);
                }
              }
              const handoffHistory = this.fallbackContinuation.prependHandoffHistory(executionContextHistory, continuationHandoff);
              const backendContext = await this.prepareConversationContext.execute({
                contextOwner,
                conversationId,
                strategy: agent.contextStrategy,
                history: handoffHistory,
                currentMessageId: contextCurrentMessageId,
                currentPrompt: parsedPrompt,
                backend: 'acp',
                contextOverhead: [agent.systemPrompt ?? '', renderMemoryContextBundle(memoryContext), sessionContext ?? '', linkedKnowledgeContext ?? ''],
                projectId: conversation.projectId ?? input.projectId,
                traceId: conversationTrace?.id,
                agentId: agent.id,
                userId: input.accountUserId,
                generationRunId,
              });
              executionContextHistory = backendContext.history;
              const conversationContextWithHandoff = this.fallbackContinuation.appendToConversationContext(
                this.withTurnHookConversationContext(backendContext.conversationContext, effectiveTurnContext),
                continuationHandoff,
              );
              if (backendContext.checkpointCreated && backendContext.checkpoint) {
                yield {
                  type: 'context-compacted',
                  checkpoint: this.toContextCheckpointEvent(backendContext.checkpoint),
                };
              }
              if (backendContext.checkpoint && journalState.call && this.contextCheckpoints) {
                await this.contextCheckpoints.linkResumeModelCall(backendContext.checkpoint.id, journalState.call.id);
              }
              await this.markJournalCallSent(journalState);
              resultStream = this.acpStream.generateStream({
                transcriptRetention: conversationTrace ? transcriptRetention : undefined,
                resolveJournalTranscript,
                memoryPrincipal: privateMemoryPrincipal,
                agent: { ...agent, acpProvider: entry.entity },
                engine: { kind: 'acp', id: entry.entity.id },
                ...(input.compressionSourceAgentId ? { nativePermissionPolicy: 'deny' as const } : {}),
                traceId: conversationTrace?.id,
                modelCallId: journalState.call?.id,
                history: backendContext.history,
                userPrompt: await resolveAcpPrompt(),
                suppliedSkillIds: explicitSkillDelivery(parsedPrompt).skillIds,
                images: parsedPrompt.flatMap((part) => {
                  if (part.type !== 'file' || !part.mediaType.startsWith('image/') || !part.dataUrl) return [];
                  return [
                    {
                      mimeType: part.mediaType,
                      data: part.dataUrl.slice(part.dataUrl.indexOf(',') + 1),
                    },
                  ];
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
                contextWindowCapTokens: input.compressionSourceAgentId ? null : userSettings.contextWindowCapTokens,
                conversationId,
                acpCommand: entry.entity.command,
                acpArgs: entry.entity.args?.length ? JSON.stringify(entry.entity.args) : null,
                acpEnv: entry.entity.envData ? JSON.stringify(entry.entity.envData) : null,
                connection: warmConnection,
                keepAlive: Boolean(warmConnection),
                generationRunId,
                onContextReady: (contextSnapshot) =>
                  this.captureConversationTraceContext(
                    conversationTrace?.id,
                    contextSnapshot,
                    { ...input, context: effectiveContext },
                    memoryContext,
                    linkedKnowledgeContext,
                    resolvedPrompt,
                    journalState.call?.id,
                  ),
              });
            } else if (entry.entity.interactionKind === 'choice' || runsAsInheritedSystemOne) {
              if (!this.decisionExplorationStream) {
                throw new BadRequestException('Motor de exploração System 1 (DecisionExplorationStreamPort) indisponível neste runtime.');
              }
              const objective =
                parsedPrompt
                  .map((part) => (part.type === 'text' ? part.text : part.type === 'file' ? `[file: ${part.path ?? part.name ?? 'attachment'}]` : ''))
                  .filter(Boolean)
                  .join('\n')
                  .trim() || input.userPrompt;
              const resolvedCaps = await this.capabilityResolver.resolve(
                agent.id,
                (conversation.projectId ?? input.projectId ?? undefined) as UUID | undefined,
              );
              const permittedMcpNames = resolvedCaps.toolPermissions.flatMap((p) =>
                (p.kind === ToolCallPermissionKind.MCP || (!p.kind && Boolean(p.mcp))) && p.mcp?.name ? [p.mcp.name] : [],
              );
              resultStream = this.decisionExplorationStream.generateStream({
                agent,
                model: runsAsInheritedSystemOne ? null : entry.entity,
                objective,
                workspaceRoot: effectiveContext?.currentPath ?? null,
                projectId: conversation.projectId ?? input.projectId ?? null,
                permittedMcpNames,
                abortSignal: attemptSignal,
                onProviderRequest: () => this.markJournalCallSent(journalState),
              });
            } else {
              const handoffHistory = this.fallbackContinuation.prependHandoffHistory(executionContextHistory, continuationHandoff);
              const backendContext = await this.prepareConversationContext.execute({
                contextOwner,
                conversationId,
                strategy: agent.contextStrategy,
                history: handoffHistory,
                currentMessageId: contextCurrentMessageId,
                currentPrompt: parsedPrompt,
                backend: 'model',
                model: this.withContextWindowCap(entry.entity, input.compressionSourceAgentId ? null : userSettings.contextWindowCapTokens),
                contextOverhead: [agent.systemPrompt ?? '', renderMemoryContextBundle(memoryContext), sessionContext ?? '', linkedKnowledgeContext ?? ''],
                projectId: conversation.projectId ?? input.projectId,
                traceId: conversationTrace?.id,
                agentId: agent.id,
                userId: input.accountUserId,
                generationRunId,
              });
              executionContextHistory = backendContext.history;
              const conversationContextWithHandoff = this.fallbackContinuation.appendToConversationContext(
                this.withTurnHookConversationContext(backendContext.conversationContext, effectiveTurnContext),
                continuationHandoff,
              );
              if (backendContext.checkpointCreated && backendContext.checkpoint) {
                yield {
                  type: 'context-compacted',
                  checkpoint: this.toContextCheckpointEvent(backendContext.checkpoint),
                };
              }
              if (backendContext.checkpoint && journalState.call && this.contextCheckpoints) {
                await this.contextCheckpoints.linkResumeModelCall(backendContext.checkpoint.id, journalState.call.id);
              }
              // For the unified sequence, disable internal model fallback (fallbackModels=[])
              // since the unified sequence is the single source of fallback order.
              resultStream = this.aiContract.generateStream({
                transcriptRetention: conversationTrace ? transcriptRetention : undefined,
                resolveJournalTranscript,
                subagentExecutionContext: input.subagentExecutionContext,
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
                projectId: conversation.projectId ?? input.projectId,
                abortSignal: attemptSignal,
                modelCallId: journalState.call?.id,
                generationRunId,
                onProviderRequest: () => this.markJournalCallSent(journalState),
                conversationId,
                parentConversationId: conversation.parentConversationId ?? null,
                agentId: input.agentId,
                traceId: conversationTrace?.id,
                preferNonStreaming:
                  sameModelRetry > 0 && !isLocalOrLoopbackProvider({ providerName: entry.entity.provider?.name, baseUrl: entry.entity.provider?.baseUrl }),
                onContextReady: (contextSnapshot) =>
                  this.captureConversationTraceContext(
                    conversationTrace?.id,
                    contextSnapshot,
                    { ...input, context: effectiveContext },
                    memoryContext,
                    linkedKnowledgeContext,
                    resolvedPrompt,
                    journalState.call?.id,
                  ),
                onProviderRequestBody: async (payload) => {
                  if (!conversationTrace?.id || !this.executionTraces) return;
                  await this.executionTraces.attachProviderTransportRequest(conversationTrace.id, {
                    modelCallId: journalState.call?.id ?? null,
                    ...payload,
                  });
                },
              });
            }

            yield { type: 'generation-progress', phase: 'waiting-provider' };
            const idleTimeoutMs = routerStreamIdleTimeout(userSettings.defaultTimeout, entry.type === 'model' ? entry.entity.routerConfig : undefined);
            const guardedStream = withStreamIdleTimeout(resultStream as AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown>, {
              backend: entryName,
              timeoutMs: idleTimeoutMs,
              firstChunkTimeoutMs: resolveFirstChunkTimeoutMs(idleTimeoutMs, {
                providerName: entry.type === 'model' ? entry.entity.provider?.name : 'acp',
                baseUrl: entry.type === 'model' ? entry.entity.provider?.baseUrl : undefined,
                routerConfig: entry.type === 'model' ? entry.entity.routerConfig : undefined,
                preferNonStreaming:
                  sameModelRetry > 0 &&
                  (entry.type !== 'model' ||
                    !isLocalOrLoopbackProvider({ providerName: entry.entity.provider?.name, baseUrl: entry.entity.provider?.baseUrl })),
              }),
              onTimeout: () => attemptController.abort(),
              isPaused: () =>
                this.acpUserPromptCoordinator.hasPending(generationRunId) ||
                this.streamIdlePauseTracker.isPaused(generationRunId) ||
                (this.subagentDialogueCoordinator?.hasPending(generationRunId) ?? false),
            });
            const onStreamChunk = async (chunk: MessageStreamChunk) => {
              this.streamIdlePauseTracker.observeStreamChunk(generationRunId, chunk as { type: string; toolCallId?: unknown });
              observedMetrics.capture(chunk);
              attemptStepUsage.capture(chunk);
              this.persistIncrementalStepUsage(chunk, journalState.call, attemptStepUsage);
              if (isNonJournaledStreamPartType(chunk.type)) return chunk;
              const safeChunk = pruneStreamChunk(chunk);
              if (!isEphemeralStreamPartType(safeChunk.type)) {
                if (transcriptRetention && conversationTrace) transcriptRetention.append(observedStreamParts, safeChunk as StoredStreamPart);
                else runRetention.append(observedStreamParts, safeChunk as StoredStreamPart);
              }
              const journaled = await journalState.buffer?.append(safeChunk);
              if (this.shouldTrackPartialStreamPart(safeChunk)) {
                if (transcriptRetention && conversationTrace) transcriptRetention.append(partialStreamParts, safeChunk as StoredStreamPart);
                else runRetention.append(partialStreamParts, safeChunk as StoredStreamPart);
              }
              return journaled ?? safeChunk;
            };
            completedGeneration = yield* workBrowserStreamJournal.track(
              onStreamChunk,
              this.streamCollector.forward(guardedStream, onStreamChunk, (text) => {
                partialText += text;
              }),
            );
            if (agent.lilkaFreeRouting && !input.modelOverride && entry.type === 'model') {
              this.freeReadiness?.recordSuccess('model', entry.id, [entry.entity.name, entry.entity.provider]);
            }
            usedModelEntity = !runsAsInheritedSystemOne && entry.type === 'model' ? entry.entity : null;
            break;
          } catch (error) {
            this.streamIdlePauseTracker.clearInFlightTools(generationRunId);
            // Stop provider/tool continuation before awaiting diagnostic recovery.
            attemptController.abort(error);
            lastError = error;
            if (agent.lilkaFreeRouting && !input.modelOverride && entry.type === 'model' && !input.abortSignal?.aborted) {
              this.freeReadiness?.recordFailure('model', entry.id, [entry.entity.name, entry.entity.provider], error);
            }
            if (!input.abortSignal?.aborted) {
              await journalState.buffer?.flush();
            }
            if (journalState.call) {
              const callStatus = input.abortSignal?.aborted || this.isAbortError(error) ? 'cancelled' : 'failed';
              await this.executionJournal?.closeModelCall(journalState.call.id, callStatus, attemptStepUsage.buildInterruptedPayload(error, backendAttempt));
            }
            if (error instanceof StreamIdleTimeoutError && conversationTrace) {
              await this.executionTraces?.appendExecutionEvent(conversationTrace.id, {
                type: 'model.stream.idle_timeout',
                source: 'model',
                modelCallId: journalState.call?.id ?? null,
                idempotencyKey: `model-idle-timeout:${generationRunId}:${backendAttempt}`,
                payload: {
                  backend: error.backend,
                  timeoutMs: error.timeoutMs,
                  phase: error.phase,
                  lastEventAt: error.lastEventAt?.toISOString() ?? null,
                },
              });
            }

            // Invalidate warm session on first ACP failure
            if (borrowedWarmSessionId && warmConnection) {
              this.acpWarmSession.invalidate(borrowedWarmSessionId, this.errorMessage(error));
              warmConnection = undefined;
            }

            if (this.canRetrySameModelTransient(input, entry, nextEntry, sameModelRetry, error)) {
              const slept = await sleepWithAbort(computeTransientRetryDelayMs(sameModelRetry), input.abortSignal);
              if (slept) {
                continuationState = await this.mergeAttemptForContinuation(
                  continuationState,
                  partialText,
                  partialStreamParts,
                  transcriptRetention?.externalized ? resolveJournalTranscript : undefined,
                  {
                    name: entryName,
                    type: entry.type,
                    reason: this.errorMessage(error),
                  },
                  generationRunId,
                );
                await this.recordSameModelRetryEvents({
                  traceId: conversationTrace?.id,
                  modelCallId: journalState.call?.id ?? null,
                  generationRunId,
                  backendAttempt,
                  entryName,
                  retryNumber: sameModelRetry + 1,
                  continuationState,
                  reason: this.errorMessage(error),
                  agentName: agent.name,
                });
                sameModelRetry += 1;
                continue;
              }
            }

            const hitRateLimit = isRateLimitError(error);
            if (entry.type === 'model' && entry.entity.credentialId) {
              triedOAuthCredentials.add(entry.entity.credentialId);
            }

            // When configured for auto-fallback on rate limit and no static next entry exists,
            // attempt another connected OAuth subscription account for the same provider.
            let resolvedNextEntry = nextEntry;
            if (
              hitRateLimit &&
              effectiveRateLimitPolicy === RateLimitSwitchPolicy.AUTO_FALLBACK &&
              !resolvedNextEntry &&
              entry.type === 'model' &&
              entry.entity.provider?.name === 'openai-account' &&
              this.executionTargetResolver
            ) {
              const alternate = await this.executionTargetResolver.findAlternateOAuthAccount('openai-account', entry.entity.credentialId ?? null);
              if (alternate && !triedOAuthCredentials.has(alternate.id)) {
                triedOAuthCredentials.add(alternate.id);
                const nextModelEntry: ResolvedExecutionEntry = {
                  type: 'model',
                  id: entry.id,
                  entity: { ...entry.entity, credentialId: alternate.id },
                };
                executionSequence.push(nextModelEntry);
                resolvedNextEntry = nextModelEntry;
              }
            }

            // Respect user's rate-limit policy for subscription accounts: manual / prompt_continue
            // never silently rotate to another account.
            const blockedByRateLimitPolicy =
              hitRateLimit &&
              effectiveRateLimitPolicy !== RateLimitSwitchPolicy.AUTO_FALLBACK &&
              entry.type === 'model' &&
              entry.entity.provider?.name === 'openai-account';

            // Check if we can retry with the next entry
            // A native command belongs to the selected ACP session/provider. Another
            // backend cannot silently reinterpret that protocol input as an ordinary prompt.
            const canRetry =
              !blockedByRateLimitPolicy &&
              input.commandOrigin !== 'acp-native' &&
              !input.abortSignal?.aborted &&
              !this.isAbortError(error) &&
              resolvedNextEntry !== undefined &&
              resolvedNextEntry.type === 'model' &&
              this.isRetryableError(error, entry.type);
            if (canRetry && resolvedNextEntry) {
              continuationState = await this.mergeAttemptForContinuation(
                continuationState,
                partialText,
                partialStreamParts,
                transcriptRetention?.externalized ? resolveJournalTranscript : undefined,
                {
                  name: entryName,
                  type: entry.type,
                  reason: this.errorMessage(error),
                },
                generationRunId,
              );
              const mergedParts = continuationState.partialStreamParts;
              const hadToolActivity = mergedParts.some((part) => part.type === 'tool-call' || part.type === 'tool-result' || part.type === 'tool-error');
              const fallbackEvent = {
                type: 'provider-fallback' as const,
                from: entryName,
                to: this.getExecutionEntryName(resolvedNextEntry),
                providerType: resolvedNextEntry.type,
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
                  idempotencyKey: `model-continuation-handoff:${generationRunId}:${backendAttempt}`,
                  payload: {
                    from: entryName,
                    to: fallbackEvent.to,
                    providerType: resolvedNextEntry.type,
                    partialTextLength: continuationState.partialText.length,
                    streamPartsCount: mergedParts.length,
                    hadToolActivity,
                  },
                });
                await this.executionTraces?.appendExecutionEvent(conversationTrace.id, {
                  type: 'model.fallback',
                  source: 'model',
                  modelCallId: journalState.call?.id ?? null,
                  idempotencyKey: `model-fallback:${generationRunId}:${backendAttempt}`,
                  payload: fallbackEvent,
                });
              }
              this.logger.warn(
                `[stream:unified-fallback] agent="${agent.name}" failedBackend="${entryName}" (${entry.type}) nextBackend="${fallbackEvent.to}" reason="${fallbackEvent.reason}"`,
              );
              yield fallbackEvent;
              sequenceIndex += 1;
              sameModelRetry = 0;
              continue;
            }

            throw error;
          }
        }
      } finally {
        if (borrowedWarmSessionId && warmConnection) {
          this.acpWarmSession.releaseAcquire(borrowedWarmSessionId);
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
        ...(continuationMetadata ? { continuationOf: continuationMetadata } : {}),
      };
      yield { type: 'generation-progress', phase: 'finalizing' };
      const citationValidation = this.knowledgeContext?.validateResponse?.(preparedKnowledge, generation.text);
      if (citationValidation && (citationValidation.valid.length || citationValidation.invalid.length)) {
        generation.providerMetadata = {
          ...(generation.providerMetadata ?? {}),
          knowledgeCitations: {
            valid: citationValidation.valid,
            invalid: citationValidation.invalid,
          },
        };
        if (citationValidation.warning) {
          const warning = {
            type: 'text-delta' as const,
            text: citationValidation.warning,
          };
          generation.text += warning.text;
          generation.streamParts.push(warning);
          await journalState.buffer?.append(warning);
          yield warning;
        }
      }
      if (fallbackEvents.length > 0) {
        generation.providerMetadata = {
          ...(generation.providerMetadata ?? {}),
          fallbackEvents,
        };
      }
      await journalState.buffer?.flush();
      if (transcriptRetention?.externalized && conversationTrace && this.transcriptSources) {
        const snapshot = await this.transcriptSources.capture(conversationTrace.id, transcriptOwner, (value) => retainTranscriptValue(runRetention, value));
        generation.streamParts = snapshot.streamParts;
        if (journalTranscriptReferenceFromParts(snapshot.streamParts) && snapshot.anchor) generation.journalTranscriptAnchor = snapshot.anchor;
      }

      // Use the model that actually ran for cost calculation, falling back to agent.model for legacy path.
      // Explicit null means an ACP backend ran, whose usage/cost metadata must not be overwritten by agent.model.
      const costModel = usedModelEntity === null ? null : resolveGenerationCostModel(usedModelEntity ?? agent.model, null, generation.providerMetadata);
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

      applySpecializedMaterializationToGeneration({
        ioProfile: agent.ioProfile,
        lifecycleTrigger: input.lifecycleTrigger,
        generationRunId,
        userPrompt: input.userPrompt,
        generation,
      });
      if (input.lifecycleTrigger !== 'child' && agent.ioProfile && AgentIoProfileSchema.safeParse(agent.ioProfile).data?.outputContract) {
        const accepted = acceptSpecializedOutputForConsumer(agent.ioProfile, generation.text);
        if (!accepted.ok)
          throw new BadRequestException({
            code: accepted.code,
            message: accepted.message,
          });
      }

      const assistantMessage = await this.messagesRepository.createAssistantConversationMessage(
        conversationId,
        generation,
        activeAccountId as UUID | null,
        generationRunId,
      );
      // Canonical save owns the identity even if a later diagnostic write fails.
      assistantPersisted = true;
      if (journalState.call) {
        await this.executionJournal?.correlateMessage(journalState.call.id, assistantMessage.id);
        await this.executionJournal?.closeModelCall(
          journalState.call.id,
          'completed',
          attemptStepUsage.buildCompletedPayload(generation.finishReason, generation.usage),
        );
        const persistedCall = await this.executionJournal?.getModelCall(journalState.call.id);
        await this.messagesRepository.updateMessage(assistantMessage.id, {
          executionId: conversationTrace?.id,
          modelCallId: generation.journalTranscriptAnchor?.modelCallId ?? journalState.call.id,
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
          payload: {
            conversationId,
            role: assistantMessage.role,
            partCount: generation.streamParts.length,
          },
        });
      }
      assistantPersisted = true;
      if (conversationTrace) await this.executionTraces?.closeExecution(conversationTrace.id, 'completed');

      this.fireAgentResponseCompleteTriggers(conversationId, conversation.projectId ?? input.projectId);
      if (conversation.kind !== ConversationKind.AGENCY) {
        this.resetIdleTimers(projectId);
      }

      await this.conversationService.touch(conversationId);
      const checkpointProjectId = conversation.projectId ?? input.projectId;
      if (checkpointProjectId)
        void (async () => {
          try {
            await this.moduleRef.get(HarnessCheckpointService, { strict: false }).conversationCompleted({
              projectId: checkpointProjectId,
              conversationId,
              title: conversation.title,
              kind: conversation.kind,
              surface: conversation.surface,
              targetRef: conversation.targetId ?? null,
              targetName: conversation.targetName ?? null,
              pinned: conversation.pinned ?? false,
              withMessages: async (consume) => {
                const sharingOwner = new ContextSourceOwner();
                try {
                  return await consume(await this.messagesRepository.findHistoryByConversationId(conversationId as UUID, sharingOwner));
                } finally {
                  sharingOwner.close();
                }
              },
              occurredAt: assistantMessage.persistedAt ?? new Date(),
            });
          } catch {
            // Journal writes are best-effort and must never affect generation.
          }
        })();

      if (!conversation.projectId) {
        try {
          const homeConversations = this.moduleRef.get(HomeDotAgentsConversationService, { strict: false });
          await homeConversations.projectHomeConversation(conversationId as UUID).catch((error) => {
            this.logger.warn(`Failed projecting Home conversation ${conversationId} to ~/.agents: ${this.errorMessage(error)}`);
          });
        } catch {
          // HomeDotAgentsConversationService is optional in isolated unit tests.
        }
      }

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
      primaryFailure = error;
      const recovery = fullPersistenceRecovery(error);
      const persistTerminal = <T>(operation: () => Promise<T>): Promise<T> => (recovery ? recovery.run(operation) : operation());
      if (recovery)
        try {
          this.logger.error(
            {
              code: 'SQLITE_FULL',
              conversationId: resolvedConversationId ?? input.conversationId,
              generationRunId,
              executionId: conversationTrace?.id ?? null,
              modelCallId: journalState.call?.id ?? null,
            },
            'Local storage prevented generation persistence',
          );
        } catch {
          /* Logging cannot replace the original storage failure or skip settlement. */
        }
      await journalState.buffer?.settleFailure(error);
      const runCancelled = Boolean(input.abortSignal?.aborted || this.isAbortError(error));
      if (journalState.call)
        await persistTerminal(async () =>
          this.executionJournal?.closeModelCall(journalState.call!.id, runCancelled ? 'cancelled' : 'failed', attemptStepUsage.buildInterruptedPayload(error)),
        ).catch(() => undefined);
      if (conversationTrace) {
        await persistTerminal(async () =>
          this.executionTraces?.appendExecutionEvent(conversationTrace.id, {
            type: 'generation.interrupted',
            source: 'system',
            modelCallId: journalState.call?.id ?? null,
            idempotencyKey: `generation-interrupted:${generationRunId}`,
            payload: {
              code: this.interruptionCode(error),
              message: this.errorMessage(error),
              canResend: true,
            },
          }),
        ).catch(() => undefined);
        await persistTerminal(async () => this.executionTraces?.closeExecution(conversationTrace.id, runCancelled ? 'cancelled' : 'failed', { error })).catch(
          () => undefined,
        );
      }
      if (!assistantPersisted && resolvedConversationId) {
        try {
          let interruptionParts: StoredStreamPart[];
          let interruptedText: string;
          let interruptedAnchor: AssistantGenerationResult['journalTranscriptAnchor'];
          if (conversationTrace && this.transcriptSources) {
            runRetention.clear();
            observedStreamParts.length = 0;
            partialStreamParts.length = 0;
            const snapshot = await this.transcriptSources.capture(conversationTrace.id, transcriptOwner, (value) => retainTranscriptValue(runRetention, value));
            interruptionParts = snapshot.streamParts;
            interruptedText = snapshot.text;
            if (journalTranscriptReferenceFromParts(snapshot.streamParts) && snapshot.anchor) interruptedAnchor = snapshot.anchor;
          } else if (conversationTrace && this.executionJournal) {
            // Provisional transport output is never a failed canonical message.
            partialText = '';
            runRetention.clear();
            observedStreamParts.length = 0;
            partialStreamParts.length = 0;
            continuationState = this.fallbackContinuation.createEmpty();
            interruptionParts = [];
            await this.executionJournal.visitCommittedConversationParts(conversationTrace.id, (part) => runRetention.append(interruptionParts, part));
            interruptedText = interruptionParts
              .filter((part) => ['text', 'text-delta'].includes(part.type))
              .map(narrativePartText)
              .join('');
          } else {
            interruptionParts = [
              ...continuationState.partialStreamParts,
              ...partialStreamParts,
              ...(!partialText && !continuationState.partialText ? [{ type: 'error' as const, error: this.errorMessage(error) }] : []),
            ];
            interruptedText = `${continuationState.partialText}${partialText}` || this.errorMessage(error);
          }
          const interruptedGeneration: AssistantGenerationResult = {
            ...(interruptedAnchor ? { journalTranscriptAnchor: interruptedAnchor } : {}),
            text: interruptedText,
            streamParts: mergePersistableStreamParts(interruptionParts),
            providerMetadata: {
              lilkaGenerationMetrics: observedMetrics.result(),
            },
          };
          const failedMessageId = randomUUID() as UUID;
          const interruptedAt = new Date();
          const failedMessage = await persistTerminal(() =>
            this.messagesRepository.createAssistantConversationMessage(
              resolvedConversationId,
              interruptedGeneration,
              activeAccountId as UUID | null,
              generationRunId,
              {
                id: failedMessageId,
                lifecycleStatus: runCancelled ? 'cancelled' : 'failed',
                executionId: conversationTrace?.id ?? null,
                modelCallId: interruptedAnchor?.modelCallId ?? journalState.call?.id ?? null,
                at: interruptedAt,
              },
            ),
          );
          assistantPersisted = true;
          // Production repository inserts lifecycle/ownership atomically. Legacy
          // repository implementations may require this compatibility patch.
          if (!['completed', 'failed', 'cancelled'].includes(failedMessage.lifecycleStatus))
            await persistTerminal(() =>
              this.messagesRepository.updateMessage(failedMessage.id, {
                lifecycleStatus: runCancelled ? 'cancelled' : 'failed',
                ...(runCancelled ? { cancelledAt: interruptedAt, completedAt: null } : { failedAt: interruptedAt, completedAt: null }),
                executionId: conversationTrace?.id ?? null,
                modelCallId: interruptedAnchor?.modelCallId ?? journalState.call?.id ?? null,
                generationRunId,
              }),
            );
          await persistTerminal(() => this.conversationService.touch(resolvedConversationId));
        } catch (recoveryError) {
          // Preserve the original failure; never replace unavailable journal data with provisional output.
          this.logger.error({ error: this.errorMessage(recoveryError) }, 'Failed to persist committed conversation prefix');
        }
      }
      // Failed runs may still have changed files. Preserve that partial result in
      // the run-owned scope so Cowork never silently loses agent output.

      this.logger.error(
        `Failed to generate conversation message stream: ${JSON.stringify({ conversationId: input.conversationId, error: this.errorMessage(error) })}`,
      );

      throw error;
    } finally {
      try {
        if (resultStream?.return) {
          try {
            await resultStream.return(undefined as never);
          } catch (cleanupError) {
            // biome-ignore lint/correctness/noUnsafeFinally: cleanup error is the only failure to report here.
            if (!primaryFailure) throw cleanupError;
            this.logger.error({ error: this.errorMessage(cleanupError) }, 'Provider cleanup failed after generation failure');
          }
        }
      } finally {
        runRetention.clear();
        transcriptRetention?.clear();
        observedStreamParts.length = 0;
        partialStreamParts.length = 0;
      }
    }
  }

  /**
   * User messages in the conversation, including the prompt of the run about to
   * start (it is persisted later, inside the stream).
   */
  private async countUserMessages(conversationId?: UUID, persistedIncomingId?: UUID, continueGeneration?: boolean): Promise<number> {
    if (!conversationId) return continueGeneration ? 0 : 1;
    const count = await this.messagesRepository.countUserMessages(conversationId, persistedIncomingId);
    return continueGeneration ? count : count + 1;
  }

  private async recoverParsedPromptFromUserMessage(message: MessageEntity, model?: ModelEntity | null): Promise<ParsedUserPrompt[]> {
    const effectivePrompt =
      typeof message.providerMetadata?.effectivePrompt === 'string' && message.providerMetadata.effectivePrompt.trim()
        ? message.providerMetadata.effectivePrompt
        : null;
    const parts: ParsedUserPrompt[] = [];
    if (effectivePrompt) {
      parts.push(...this.userPromptParser.parse(effectivePrompt));
    }
    if (Array.isArray(message.content)) {
      const localPaths: LocalAttachmentRef[] = [];
      for (const part of message.content) {
        if (!part || typeof part !== 'object') continue;
        if (part.type === 'text' && typeof part.text === 'string') {
          if (!effectivePrompt) parts.push(...this.userPromptParser.parse(part.text));
          continue;
        }
        const record = part as Record<string, unknown>;
        if ((record.type === 'file' || record.type === 'image') && typeof record.path === 'string' && record.path.trim()) {
          localPaths.push({ path: record.path });
        } else if (record.type === 'file' && typeof record.mediaType === 'string') {
          parts.push(part as ParsedUserPrompt);
        }
      }
      if (localPaths.length > 0) {
        try {
          parts.push(...(await this.localAttachmentResolver.resolve(localPaths, model)));
        } catch {
          for (const part of message.content) {
            const record = part as Record<string, unknown>;
            if ((record.type === 'file' || record.type === 'image') && typeof record.mediaType === 'string') {
              parts.push(part as ParsedUserPrompt);
            }
          }
        }
      }
    } else if (!effectivePrompt && typeof message.content === 'string') {
      parts.push(...this.userPromptParser.parse(message.content));
    } else if (!effectivePrompt && typeof message.input === 'string' && message.input.trim()) {
      parts.push(...this.userPromptParser.parse(message.input));
    }
    return parts.length > 0 ? parts : [{ type: 'text', text: '' }];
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
    continuation?: {
      partialText: string;
      partialStreamParts: StoredStreamPart[];
    },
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

  private interruptionCode(
    error: unknown,
  ): 'stream_idle_timeout' | 'provider_connection_lost' | 'fallback_exhausted' | 'hook_configuration_error' | 'internal_error' {
    if (error instanceof StreamIdleTimeoutError) return 'stream_idle_timeout';
    const message = this.errorMessage(error).toLowerCase();
    if (isInternalPersistenceError(message)) return 'internal_error';
    if (isHookConfigurationError(message)) return 'hook_configuration_error';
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
      return [
        {
          name: mcp.name,
          transport: mcp.transport,
          command: mcp.command,
          args: mcp.args,
          url: mcp.url,
          envData: mcp.envData,
        },
      ];
    });
  }

  private withContextWindowCap(model: ModelEntity, cap: number | null | undefined): ModelEntity {
    const effectiveContextWindow = resolveEffectiveContextWindow(model.contextWindow, cap);
    return effectiveContextWindow === model.contextWindow ? model : ({ ...model, contextWindow: effectiveContextWindow } as ModelEntity);
  }

  private persistIncrementalStepUsage(chunk: MessageStreamChunk, call: ExecutionModelCallEntity | null, usageAccumulator: StepUsageAccumulator): void {
    if (chunk.type !== 'finish-step' || !call || !this.executionJournal?.recordStepUsage) return;
    const snapshot = usageAccumulator.buildIncrementalUsageSnapshot();
    if (!snapshot) return;
    void this.executionJournal.recordStepUsage(call.id, snapshot).catch(() => undefined);
  }

  private canRetrySameModelTransient(
    input: StartConversationGenerationInput,
    entry: ResolvedExecutionEntry,
    nextEntry: ResolvedExecutionEntry | undefined,
    sameModelRetry: number,
    error: unknown,
  ): boolean {
    if (input.commandOrigin === 'acp-native' || input.abortSignal?.aborted) return false;
    if (entry.type !== 'model' || nextEntry !== undefined) return false;
    if (sameModelRetry >= MAX_TRANSIENT_SAME_MODEL_RETRIES) return false;
    return this.isRetryableError(error, entry.type) && isTransientStreamTransportError(error);
  }

  private async mergeAttemptForContinuation(
    continuationState: FallbackContinuationState,
    partialText: string,
    partialStreamParts: StoredStreamPart[],
    resolveJournalTranscript: (() => Promise<StoredStreamPart[]>) | undefined,
    failedBackend: { name: string; type: 'acp' | 'model'; reason: string },
    generationRunId: UUID,
  ): Promise<FallbackContinuationState> {
    const parts = resolveJournalTranscript ? await resolveJournalTranscript() : partialStreamParts;
    const nextState = this.fallbackContinuation.mergeAttempt(continuationState, partialText, parts, failedBackend);
    this.acpUserPromptCoordinator.cancelPending(generationRunId);
    this.subagentDialogueCoordinator?.cancelAll(generationRunId, 'cancelled');
    return nextState;
  }

  private async recordSameModelRetryEvents(params: {
    traceId?: string;
    modelCallId: string | null;
    generationRunId: UUID;
    backendAttempt: number;
    entryName: string;
    retryNumber: number;
    continuationState: FallbackContinuationState;
    reason: string;
    agentName: string;
  }): Promise<void> {
    const mergedParts = params.continuationState.partialStreamParts;
    const hadToolActivity = mergedParts.some((part) => part.type === 'tool-call' || part.type === 'tool-result' || part.type === 'tool-error');
    if (params.traceId) {
      await this.executionTraces?.appendExecutionEvent(params.traceId, {
        type: 'model.continuation_handoff',
        source: 'model',
        modelCallId: params.modelCallId,
        idempotencyKey: `model-continuation-handoff:${params.generationRunId}:${params.backendAttempt}`,
        payload: {
          from: params.entryName,
          to: params.entryName,
          providerType: 'model',
          sameModelRetry: params.retryNumber,
          partialTextLength: params.continuationState.partialText.length,
          streamPartsCount: mergedParts.length,
          hadToolActivity,
        },
      });
    }
    this.logger.warn(
      `[stream:transient-retry] agent="${params.agentName}" backend="${params.entryName}" retry=${params.retryNumber}/${MAX_TRANSIENT_SAME_MODEL_RETRIES} reason="${params.reason}"`,
    );
  }

  private isRetryableError(error: unknown, backendType: 'acp' | 'model'): boolean {
    if (backendType === 'acp') return false;
    if (this.errorMessage(error).includes('CONTEXT_SOURCE_CAPACITY')) return false;
    if (findLocalResourceError(error)) return false;
    if (error instanceof StreamIdleTimeoutError) return true;
    if (this.isAbortError(error)) return false;
    const message = this.errorMessage(error).toLowerCase();
    if (error instanceof StreamCapacityError || isInternalPersistenceError(message) || (message.includes('closed_execution_') && message.includes('budget')))
      return false;
    return backendType === 'model';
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
      const fireEventTrigger = this.moduleRef.get(FireEventTriggerUseCase, {
        strict: false,
      });
      const context = `Agent response completed for conversation ${conversationId}.`;
      fireEventTrigger
        .execute({
          type: TriggerType.AGENT_RESPONSE_COMPLETE,
          projectId,
          context,
          source: { conversationId },
        })
        .catch(() => {});
      // Preserve the existing system event for persisted triggers and internal workflows.
      fireEventTrigger
        .execute({
          type: TriggerType.CONVERSATION_END,
          projectId,
          context,
          source: { conversationId },
        })
        .catch(() => {});
    } catch (error) {
      this.logger.warn(`Agent response complete trigger unavailable: ${this.errorMessage(error)}`);
    }
  }

  private resetIdleTimers(projectId?: string | null): void {
    try {
      const idleTimerRegistry = this.moduleRef.get(IdleTimerRegistryContract, {
        strict: false,
      });
      if (projectId && typeof idleTimerRegistry.resetForProject === 'function') {
        idleTimerRegistry.resetForProject(projectId);
      } else {
        idleTimerRegistry.resetAll();
      }
    } catch {
      // Idle timer registry not available — skip silently
    }
  }

  private async captureConversationTraceContext(
    traceId: string | undefined,
    contextSnapshot: Record<string, unknown>,
    input: {
      attachments?: LocalAttachmentRef[];
      uploadedAttachmentParts?: ParsedUserPrompt[];
      context?: WorkspaceContext;
    },
    _memoryContext: import('@/server/lilka/memories/domain/services/memory-context.types').MemoryContextBundle,
    _knowledgeContext: string,
    resolvedPrompt: Awaited<ReturnType<PromptDirectiveResolverService['resolve']>>,
    explicitModelCallId?: string | null,
  ): Promise<void> {
    if (!traceId || !this.executionTraces) return;
    const requestMeta = (contextSnapshot.requestMetadata as Record<string, unknown> | undefined) ?? {};
    const resolvedModelCallId =
      explicitModelCallId ?? (typeof requestMeta.modelCallId === 'string' && requestMeta.modelCallId ? requestMeta.modelCallId : null);
    await this.executionTraces.captureConversationContext(traceId, {
      modelCallId: resolvedModelCallId,
      context: {
        ...contextSnapshot,
        requestMetadata: {
          ...requestMeta,
          ...(input.context ? { workspace: input.context } : {}),
          ...(input.attachments?.length || input.uploadedAttachmentParts?.length
            ? {
                attachments: [...(input.attachments ?? []), ...(input.uploadedAttachmentParts ?? [])],
              }
            : {}),
          prompt: {
            original: resolvedPrompt.originalPrompt,
            effective: resolvedPrompt.prompt,
          },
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
    parentConversationId?: UUID;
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
      parentConversationId: input.parentConversationId,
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
}): string | null {
  if (input.inherited) return input.inherited.trim() || null;
  return input.hookInstructions ?? null;
}

export function hasMeaningfulAssistantOutput(message: Pick<MessageEntity, 'content' | 'output' | 'streamParts' | 'lifecycleStatus'>): boolean {
  const parts = Array.isArray(message.streamParts) ? message.streamParts : [];
  const hasMeaningfulPart = parts.some(
    (part) =>
      part &&
      typeof part === 'object' &&
      (part.type === 'text-delta' ||
        part.type === 'reasoning' ||
        part.type === 'reasoning-delta' ||
        part.type === 'tool-call' ||
        part.type === 'tool-result' ||
        part.type === 'tool-error' ||
        part.type === 'acp-user-prompt' ||
        part.type === 'acp-user-prompt-resolved'),
  );
  if (hasMeaningfulPart) return true;
  const text = (typeof message.output === 'string' ? message.output : typeof message.content === 'string' ? message.content : '').trim();
  if (!text) return false;
  const isErrorOnlyStub = parts.length > 0 && parts.every((part) => part && typeof part === 'object' && part.type === 'error');
  return !isErrorOnlyStub;
}

export function buildInterruptedTurnContinuationContext(partialAssistants: MessageEntity[], reason: GenerationContinuationReason): string | null {
  const allParts: StoredStreamPart[] = partialAssistants.flatMap((message) => (Array.isArray(message.streamParts) ? message.streamParts : []));
  const completedIds = new Set<string>();
  const toolParts: StoredStreamPart[] = [];
  for (const part of allParts) {
    if (!part || typeof part !== 'object') continue;
    if (part.type === 'tool-result' || part.type === 'tool-error') {
      if (typeof part.toolCallId === 'string') completedIds.add(part.toolCallId);
      toolParts.push(part);
    } else if (part.type === 'tool-call') {
      toolParts.push(part);
    }
  }
  const danglingToolCalls = toolParts.filter((part) => part.type === 'tool-call' && typeof part.toolCallId === 'string' && !completedIds.has(part.toolCallId));
  if (toolParts.length === 0) return null;
  const sections: string[] = [
    reason === 'cancelled'
      ? 'Continuation context: the previous assistant turn was paused by the user after partial tool activity.'
      : 'Continuation context: the previous assistant turn was interrupted by an error after partial tool activity.',
  ];
  if (danglingToolCalls.length > 0) {
    const names = danglingToolCalls.map((part) => (typeof part.toolName === 'string' ? part.toolName : 'unknown')).join(', ');
    sections.push(`Interrupted tool calls that did not produce a result: ${names}`);
  }
  const serialized = JSON.stringify(toolParts, null, 2);
  const MaxChars = 8_000;
  const bounded = serialized.length <= MaxChars ? serialized : `${serialized.slice(0, MaxChars)}… [truncated: ${toolParts.length} parts]`;
  sections.push(`Recorded tool activity from interrupted turn:\n${bounded}`);
  return sections.join('\n\n');
}
