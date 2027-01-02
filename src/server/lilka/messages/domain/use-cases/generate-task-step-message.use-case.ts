import { randomUUID } from 'node:crypto';
import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { MemoryEngineExecutionSnapshotService } from '@/server/lilka/memories/domain/services/memory-engine-execution-snapshot.service';
import { resolvePrivateMemoryPrincipal } from '@/server/lilka/memories/domain/services/private-memory-principal';
import { ExecutionJournalService, StepUsageAccumulator } from '@/server/lilka/messages/journal/application/services/execution-journal.service';
import { ExecutionTraceService } from '@/server/lilka/messages/journal/application/services/execution-trace.service';
import { DEFAULT_JOURNAL_PART_MAX_BYTES, JournalPartBuffer } from '@/server/lilka/messages/journal/application/services/journal-part-buffer';
import type { ExecutionModelCallEntity } from '@/server/lilka/messages/journal/domain/entities/execution-model-call.entity';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ModelsRepository } from '@/server/lilka/models/domain/repositories/models.repository';
import { UpdateStepUseCase } from '@/server/lilka/steps/domain/use-cases/update-step.use-case';
import { TaskCommentService } from '@/server/lilka/task-comments/domain/services/task-comment.service';
import { pruneStreamChunk } from '@/server/lilka/tools/domain/services/tool-output-pruner';
import { resolveAuthorIdentity } from '@/server/lilka/user-settings/domain/services/author-identity.resolver';
import { isSystemOneCognitiveKind } from '@/server/shared/enums/agents/agent-cognitive-kind.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { resolveGenerationCostModel } from '@/server/shared/helpers/generation-cost-model.helper';
import { StreamRunRetention } from '@/server/shared/helpers/http/stream-resource-budget';
import { journalTranscriptReferenceFromParts } from '@/server/shared/helpers/journal-transcript-reference';
import { LanguageModelUsageHelper } from '@/server/shared/helpers/language-model-usage.helper';
import { AgentIoProfileSchema } from '@/server/shared/specialized-agents/agent-io-profile.schema';
import { acceptSpecializedOutputForConsumer } from '@/server/shared/specialized-agents/specialized-output-consumer';
import { applySpecializedMaterializationToGeneration } from '@/server/shared/specialized-agents/specialized-run-materialization';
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
import { ConversationContextHookContract } from '../contracts/conversation-context-hook.contract';
import { DecisionExplorationStreamPort } from '../contracts/decision-exploration-stream.port';
import { KnowledgeContextContract, prepareKnowledgeContext } from '../contracts/knowledge-context.contract';
import { MemoryContextContract } from '../contracts/memory-context.contract';
import { StepContextContract } from '../contracts/step-context.contract';
import { UserSettingsContract } from '../contracts/user-settings.contract';
import { MessagesRepository } from '../repositories/messages.repository';
import { AcpUserPromptCoordinator } from '../services/acp-user-prompt-coordinator.service';
import { buildAgencyOrchestrationOperationalBlock, buildLineContextBlock, type UpstreamTrailRecord } from '../services/agency-orchestration-operational';
import { AgentCapabilityResolverService } from '../services/agent-capability-resolver.service';
import { resolveAgentExecutionEntries } from '../services/agent-execution-sequence';
import { AssistantStreamCollectorService } from '../services/assistant-stream-collector.service';
import { explicitSkillDelivery } from '../services/capability-context';
import { ContextSourceOwner } from '../services/context-source-owner';
import { resolveEffectiveContextWindow } from '../services/context-window-policy';
import { buildDelegatedTaskContext } from '../services/delegated-task-context';
import { FallbackContinuationService, type FallbackContinuationState } from '../services/fallback-continuation.service';
import { JournalTranscriptRetention, retainTranscriptValue } from '../services/journal-transcript-retention';
import { type JournalTranscriptOwner, JournalTranscriptSourceService } from '../services/journal-transcript-source.service';
import { LocalAttachmentResolverService } from '../services/local-attachment-resolver.service';
import { MessageStreamService } from '../services/message-stream.service';
import { ObservedGenerationMetrics } from '../services/observed-generation-metrics';
import { PromptDirectiveResolverService } from '../services/prompt-directive-resolver.service';
import {
  buildSendTaskRouteCatalog,
  normalizeAgencyOutcomeLabel,
  type SendTaskRouteCatalogEntry,
  validateSendTaskRoute,
} from '../services/send-task-route-validation';
import { resolveStationHarness, stationCapabilities, stationPermissions } from '../services/station-harness';
import { StreamIdlePauseTracker } from '../services/stream-idle-pause-tracker.service';
import { isLocalOrLoopbackProvider, resolveFirstChunkTimeoutMs, StreamIdleTimeoutError, withStreamIdleTimeout } from '../services/stream-idle-timeout';
import { isEphemeralStreamPartType, isNonJournaledStreamPartType, mergePersistableStreamParts } from '../services/stream-part-coalescence';
import { SubagentDialogueCoordinator } from '../services/subagent-dialogue-coordinator.service';
import { findLastBlockedSendTaskReason, hasSuccessfulCorrelatedToolResult } from '../services/task-control-tool-result';
import {
  computeTransientRetryDelayMs,
  isTransientStreamTransportError,
  MAX_TRANSIENT_SAME_MODEL_RETRIES,
  sleepWithAbort,
} from '../services/transient-stream-retry.helper';
import { UserPromptParserService } from '../services/user-prompt-parser.service';

type AgencyWorkflowPromptContext = {
  name: string;
  description: string;
  members: Array<{
    stepId: string;
    stepName: string;
    stepDescription: string | null;
    agentName: string;
    allowedNextStepIds: string[];
  }>;
};

type StepContextWithWorkflow = Awaited<ReturnType<StepContextContract['queryTaskStepContext']>> & {
  agencyWorkflow?: AgencyWorkflowPromptContext | null;
  allowedNextStepIds?: string[];
  finalStepId?: string | null;
  failStepId?: string | null;
};

type SendTaskStreamPart = StoredStreamPart & {
  type: 'tool-call';
  toolName: 'send_task';
  input: {
    instruction?: unknown;
    targetStepId?: unknown;
    label?: unknown;
    observations?: unknown;
    artifacts?: unknown;
    verification?: unknown;
    walkthrough?: unknown;
  };
};

function optionalTrimmedText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed || undefined;
}

function optionalArtifactsList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const normalized = [
    ...new Set(
      value
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  ];
  return normalized.length > 0 ? normalized : undefined;
}

function toTopologySummaries(
  explicitSteps: import('@/server/lilka/tasks/domain/types/task.types').LineTopologyStepSummary[] | undefined,
  workflow: AgencyWorkflowPromptContext | null | undefined,
): import('@/server/lilka/tasks/domain/types/task.types').LineTopologyStepSummary[] {
  if (explicitSteps?.length) return explicitSteps;
  return (workflow?.members ?? []).map((member) => ({
    id: member.stepId,
    name: member.stepName,
    description: member.stepDescription,
    agentName: member.agentName,
    allowedNextStepIds: member.allowedNextStepIds,
  }));
}

type WorkflowTransitionCandidate = { kind: 'CONTINUE'; targetStepId: string; label: string };
const WORKFLOW_TRANSITION_CONTINUE = 'CONTINUE' as const;

function persistIncrementalTaskStepUsage(
  journal: ExecutionJournalService | undefined,
  modelCallId: string | undefined,
  stepUsage: StepUsageAccumulator,
  chunkType: string,
): void {
  if (chunkType !== 'finish-step' || !journal || !modelCallId) return;
  const snapshot = stepUsage.buildIncrementalUsageSnapshot();
  if (snapshot) void journal.recordStepUsage(modelCallId, snapshot).catch(() => undefined);
}

function shouldRetrySameTaskModel(entryType: 'acp' | 'model', sameModelRetry: number, aborted: boolean, error: unknown): boolean {
  if (aborted || entryType !== 'model' || sameModelRetry >= MAX_TRANSIENT_SAME_MODEL_RETRIES) return false;
  return isTransientStreamTransportError(error);
}

@Injectable()
export class GenerateTaskStepMessageUseCase {
  constructor(
    private readonly userPromptParser: UserPromptParserService,
    private readonly aiContract: AiContract,
    private readonly acpStream: AcpStreamPort,
    private readonly userSettingsService: UserSettingsContract,
    private readonly messagesRepository: MessagesRepository,
    private readonly agentService: AgentContract,
    private readonly stepContextService: StepContextContract,
    private readonly promptDirectiveResolver: PromptDirectiveResolverService,
    private readonly localAttachmentResolver: LocalAttachmentResolverService,
    private readonly streamCollector: AssistantStreamCollectorService,
    private readonly messageStream: MessageStreamService,
    private readonly memoryContext: MemoryContextContract,
    private readonly updateStepUseCase: UpdateStepUseCase,
    private readonly capabilityResolver: AgentCapabilityResolverService,
    private readonly streamIdlePauseTracker: StreamIdlePauseTracker,
    private readonly fallbackContinuation: FallbackContinuationService,
    private readonly acpUserPromptCoordinator: AcpUserPromptCoordinator,
    @InjectPinoLogger(GenerateTaskStepMessageUseCase.name)
    private readonly logger: PinoLogger,
    @Optional() private readonly executionTraces?: ExecutionTraceService,
    @Optional() private readonly executionJournal?: ExecutionJournalService,
    @Optional() private readonly taskComments?: TaskCommentService,
    @Optional() private readonly knowledgeContext?: KnowledgeContextContract,
    @Optional() private readonly contextHooks?: ConversationContextHookContract,
    @Optional() private readonly subagentDialogueCoordinator?: SubagentDialogueCoordinator,
    @Optional() private readonly removedCoordinatorSlot?: never,
    @Optional() private readonly removedContextSelectionSlot?: never,
    @Optional() private readonly removedTelemetrySlot?: never,
    @Optional() private readonly memoryEngineSnapshot?: MemoryEngineExecutionSnapshotService,
    @Optional() private readonly transcriptSources?: JournalTranscriptSourceService,
    @Optional() private readonly decisionExplorationStream?: DecisionExplorationStreamPort,
    @Optional() private readonly modelsRepository?: ModelsRepository,
  ) {}

  /**
   * Builds the `workflow_transition` decision candidates strictly from the step's
   * legal `allowedNextStepIds` — any step outside that authorized list is never a
   * candidate, so an illegal transition cannot bypass the normal Tool validator.
   */
  private buildWorkflowTransitionCandidates(allowedNextStepIds: string[] | undefined, catalog: SendTaskRouteCatalogEntry[]): WorkflowTransitionCandidate[] {
    return (allowedNextStepIds ?? []).map((stepId) => ({
      kind: WORKFLOW_TRANSITION_CONTINUE,
      targetStepId: stepId,
      label: catalog.find((entry) => entry.id === stepId)?.name ?? stepId,
    }));
  }

  /**
   * Revalidates a proposed workflow transition through the same
   * deterministic `validateSendTaskRoute` guard the real `send_task` tool call uses.
   * Returns `null` when the plan is absent or fails validation — the runtime never
   * trusts a proposal to bypass the sovereign route validator.
   */
  private materializeWorkflowSendTask(input: {
    targetStepId?: string;
    completionMode: import('@/server/lilka/tasks/domain/types/task.types').AgencyCompletionMode;
    finalStepId?: string | null;
    failStepId?: string | null;
    allowedNextStepIds?: string[];
    catalog: SendTaskRouteCatalogEntry[];
  }): { resolvedStepId: string; label: string } | null {
    if (!input.targetStepId) return null;
    const validation = validateSendTaskRoute({
      completionMode: input.completionMode,
      finalStepId: input.finalStepId,
      failStepId: input.failStepId,
      allowedNextStepIds: input.allowedNextStepIds,
      targetStepId: input.targetStepId,
      catalog: input.catalog,
    });
    if (!validation.success) return null;
    const label = input.catalog.find((entry) => entry.id === validation.resolvedStepId)?.name ?? validation.resolvedStepId;
    return { resolvedStepId: validation.resolvedStepId, label };
  }

  async execute(input: {
    taskId: string;
    taskTitle?: string | null;
    collaborationProtocolVersion?: number | null;
    attemptId?: string | null;
    stepVisitId?: string | null;
    projectId?: string | null;
    commandId?: string | null;
    stepId?: string | null;
    agentId?: string | null;
    agencyId?: string | null;
    stepName?: string;
    stepDescription?: string | null;
    stepKind?: import('@/server/shared/constants/step-kind.constants').StepKind;
    stepAttempt?: number;
    stepMaxAttempts?: number;
    entryStepId?: string | null;
    lineTopologySteps?: import('@/server/lilka/tasks/domain/types/task.types').LineTopologyStepSummary[];
    input: string;
    userPrompt?: string;
    originalTaskInput?: string;
    delegatedAgencyExecution?: boolean;
    inputSource?: 'user-input' | 'previous-step-output';
    content?: StreamContentPart[];
    attachments?: LocalAttachmentRef[];
    context?: WorkspaceContext;
    abortSignal?: AbortSignal;
    canExitSubagency?: boolean;
    terminalStep?: boolean;
    continuousLoop?: boolean;
    completionMode?: import('@/server/lilka/tasks/domain/types/task.types').AgencyCompletionMode;
    forceSendTaskHandoff?: boolean;
    forceCompletionMode?: import('@/server/lilka/tasks/domain/types/task.types').AgencyCompletionMode;
    onChunk?: (chunk: MessageStreamChunk) => void;
    resolveStepExecutions?: () => Promise<
      Array<{
        stepId: string;
        stepName: string;
        agentName?: string | null;
        status: string;
        attempt?: number;
        input: string;
        output?: string | null;
        observations?: string | null;
        artifacts?: string[] | null;
        verification?: string | null;
        walkthrough?: string | null;
        startedAt?: string;
        completedAt?: string;
        validation?: { status: string; feedback?: string } | null;
      }>
    >;
  }): Promise<{
    messageId: string;
    output: string;
    usage?: AssistantGenerationResult['usage'];
    sendTasks?: import('@/server/lilka/tasks/domain/types/task.types').SendTaskHandoff[];
  }> {
    const step = await this.resolveStepContext(input);
    const frozen = await this.memoryEngineSnapshot?.binding(input.taskId, step.id);
    const allowUnconfiguredModel = Boolean(input.context?.originModelId || input.context?.originAgentId);
    const liveAgent = await this.agentService.queryAgentById(frozen?.agentId ?? step.agentId, { allowUnconfiguredModel });
    const agent = this.memoryEngineSnapshot ? ((await this.memoryEngineSnapshot.apply(input.taskId, step.id, liveAgent)) as typeof liveAgent) : liveAgent;
    if (frozen) {
      step.agentId = frozen.agentId!;
      step.description = frozen.description ?? step.description;
    }
    const observedStreamParts: StoredStreamPart[] = [];
    return this.executeForAgent(input, step, agent, observedStreamParts);
  }

  private async executeForAgent(
    input: Parameters<GenerateTaskStepMessageUseCase['execute']>[0],
    step: Awaited<ReturnType<GenerateTaskStepMessageUseCase['resolveStepContext']>>,
    sourceAgent: Awaited<ReturnType<AgentContract['queryAgentById']>>,
    observedStreamParts: StoredStreamPart[],
  ): ReturnType<GenerateTaskStepMessageUseCase['execute']> {
    const stationHarness = step.agencyId || step.stationHarness ? resolveStationHarness(sourceAgent, step.stationHarness) : undefined;
    const agent = stationHarness
      ? {
          ...sourceAgent,
          injectUserMemory: stationHarness.userMemory,
          injectProjectMemory: stationHarness.projectMemory,
          injectKnowledgeContext: stationHarness.knowledge,
          injectSkillMarkdown: stationHarness.skillMarkdown,
          toolCallPermissions: stationPermissions(sourceAgent.toolCallPermissions ?? [], stationHarness),
        }
      : sourceAgent;
    const observedMetrics = new ObservedGenerationMetrics();
    this.logger.info(
      `Generating task message stream: ${JSON.stringify({
        taskId: input.taskId,
        stepId: input.stepId,
        agentId: input.agentId,
        promptLength: input.input.length,
        contentParts: input.content?.length ?? 0,
        attachments: input.attachments?.length ?? 0,
        hasContext: Boolean(input.context),
      })}`,
    );

    let resultStream: AsyncGenerator<MessageStreamChunk, AssistantGenerationResult | undefined, unknown> | undefined;
    const runRetention = new StreamRunRetention();
    const transcriptRetention = this.transcriptSources && this.executionJournal ? new JournalTranscriptRetention() : undefined;
    const contextOwner = new ContextSourceOwner();
    const assistantId = randomUUID() as UUID;
    let partialText = '';
    const partialStreamParts: StoredStreamPart[] = [];
    const journalState: { call: ExecutionModelCallEntity | null; buffer: JournalPartBuffer | null } = { call: null, buffer: null };
    let assistantPersisted = false;
    let completedGeneration: AssistantGenerationResult | undefined;
    let continuationState: FallbackContinuationState = this.fallbackContinuation.createEmpty();
    let attemptStepUsage = new StepUsageAccumulator();

    const streamStepId = step.id;
    const persistedStepId = input.stepId ? (input.stepId as UUID) : null;
    this.logger.info(
      `Loaded agent for task step message: ${JSON.stringify({ taskId: input.taskId, stepId: step.id, agentId: step.agentId, model: agent.model?.name })}`,
    );

    // Inter-station handoffs carry machine-assembled diffs/evidence (`<workspace_evidence>`)
    // that often contain decorators or compiler pragmas (`@Injectable()`, `@param`, `//comment`);
    // only user-originated inputs should undergo interactive slash/skill/@file directive parsing.
    const resolvedPrompt =
      input.inputSource === 'previous-step-output'
        ? {
            originalPrompt: input.input,
            prompt: input.input,
            parts: [],
            explicitSkills: [],
            fileMentions: [],
          }
        : await this.promptDirectiveResolver.resolve(input.input, input.projectId as UUID | null | undefined, input.commandId as UUID | null | undefined);

    const taskMissionContext =
      !input.delegatedAgencyExecution && input.originalTaskInput && input.inputSource !== 'user-input' ? input.originalTaskInput : undefined;
    const localPrompt = this.formatTaskPrompt({
      userPrompt: resolvedPrompt.prompt,
      inputSource: input.inputSource,
    });
    const taskPrompt = input.delegatedAgencyExecution
      ? buildDelegatedTaskContext({
          taskId: input.taskId,
          stepId: step.id,
          stepName: step.name,
          originalObjective: input.originalTaskInput,
          receivedInput: localPrompt,
        })
      : localPrompt;

    const executionSequence = await this.resolveTaskStepExecutionSequence(agent, input.context);
    const inheritedModel = executionSequence[0]?.type === 'model' ? executionSequence[0].entity : null;
    const model = agent.model ?? inheritedModel;
    const attachmentParts = await this.localAttachmentResolver.resolve(input.attachments ?? [], model);

    const userSettings = await this.userSettingsService.getOrCreateDefault();

    const promptParts = [
      ...(input.content
        ? this.parseContentParts(input.content, taskPrompt)
        : input.inputSource === 'previous-step-output'
          ? [{ type: 'text' as const, text: taskPrompt }]
          : this.userPromptParser.parse(taskPrompt)),
      ...resolvedPrompt.parts,
      ...attachmentParts,
    ];
    const parsedPrompt = promptParts.filter((part) => {
      if (!stationHarness || part.type !== 'file' || !part.url?.startsWith('skill://')) return true;
      if (stationHarness.skillMarkdown === false) return false;
      return !stationHarness.skillNames || agent.toolCallPermissions?.some(({ skill }) => skill && part.url === `skill://${skill.id}/SKILL.md`);
    });

    const activeAccountId = userSettings.activeAccountId ?? null;
    const privateMemoryPrincipal = resolvePrivateMemoryPrincipal(userSettings);
    // Authorship embedded on the task message, frozen at send time (id never null, no photo).
    const authorIdentity = resolveAuthorIdentity(userSettings);
    const userTaskMessage = await this.messagesRepository.createUserTaskMessage(
      input.taskId as UUID,
      persistedStepId,
      parsedPrompt,
      authorIdentity.authorId as UUID,
      authorIdentity.authorName,
    );

    this.logger.info(
      `Prepared task prompt: ${JSON.stringify({
        taskId: input.taskId,
        stepId: input.stepId,
        parts: parsedPrompt.length,
        directiveParts: resolvedPrompt.parts.length,
        attachmentParts: attachmentParts.length,
      })}`,
    );

    const systemPrompt = agent.systemPrompt?.trim() ?? '';
    const continuousLoop = Boolean(input.continuousLoop ?? step.continuousLoop);
    const completionMode =
      input.completionMode ?? (input.terminalStep && !continuousLoop ? 'task_terminal' : input.canExitSubagency ? 'subagency_terminal' : 'handoff');
    const effectiveAllowedNextStepIds =
      continuousLoop && step.finalStepId ? (step.allowedNextStepIds ?? []).filter((id) => id !== step.finalStepId) : step.allowedNextStepIds;
    const stepCatalog = buildSendTaskRouteCatalog({
      agencyWorkflow: step.agencyWorkflow,
      finalStepId: step.finalStepId,
      failStepId: step.failStepId,
    });
    const upstreamRecords = input.resolveStepExecutions ? await input.resolveStepExecutions().catch(() => []) : [];
    const agencyContext = this.formatAgencySystemContext({
      baseSystemPrompt: agent.systemPrompt,
      taskTitle: input.taskTitle,
      stepId: step.id,
      stepName: step.name,
      stepDescription: step.description,
      stepKind: input.stepKind,
      stepAttempt: input.stepAttempt,
      stepMaxAttempts: input.stepMaxAttempts,
      entryStepId: input.entryStepId,
      lineTopologySteps: input.lineTopologySteps,
      upstreamRecords,
      agencyWorkflow: step.agencyWorkflow,
      allowedNextStepIds: effectiveAllowedNextStepIds,
      finalStepId: step.finalStepId,
      failStepId: step.failStepId,
      completionMode,
      continuousLoop,
      parallelBranch: Boolean(step.parallelParentId),
      protocolNudge: Boolean(input.forceSendTaskHandoff || input.forceCompletionMode),
    });

    const taskProjectId = (input.projectId ?? null) as UUID | null;
    const generationRunId = userTaskMessage.id as UUID;
    const capturedContext = taskProjectId
      ? await this.contextHooks?.capture({
          projectId: taskProjectId,
          stationHarness,
          agentId: step.agentId,
          taskId: input.taskId,
          generationRunId,
          cwd: input.context?.currentPath,
          prompt: input.input,
          signal: input.abortSignal,
        })
      : undefined;
    const taskTrace = await this.executionTraces?.ensureTaskTrace(input.taskId);
    const transcriptOwner: JournalTranscriptOwner = {
      principalId: privateMemoryPrincipal,
      ownerKind: 'task',
      taskId: input.taskId,
      taskInputMessageId: userTaskMessage.id,
      taskStepKey: step.id,
    };
    const resolveJournalTranscript = async () => {
      if (!this.transcriptSources || !taskTrace) throw new Error('JOURNAL_TRANSCRIPT_SOURCE_UNAVAILABLE');
      await journalState.buffer?.flush();
      return this.transcriptSources.materializeForContext(taskTrace.id, transcriptOwner, contextOwner, input.abortSignal);
    };
    const startJournalAttempt = async (backendAttempt: number, providerKind: string, modelId?: string | null) => {
      if (!taskTrace || !this.executionJournal) return null;
      const call = await this.executionJournal.startModelCall({
        executionId: taskTrace.id,
        idempotencyKey: `task:${input.taskId}:step:${persistedStepId ?? step.id}:message:${userTaskMessage.id}:backend:${backendAttempt}`,
        stepId: persistedStepId ?? step.id ?? null,
        attemptId: input.attemptId ?? null,
        stepVisitId: input.stepVisitId ?? null,
        phase: input.forceSendTaskHandoff || input.forceCompletionMode ? 'protocol_nudge' : backendAttempt === 1 ? 'initial' : 'retry',
        backendAttempt,
        providerKind,
        modelId: modelId ?? null,
      });
      journalState.call = call;
      journalState.buffer = new JournalPartBuffer(this.executionJournal, taskTrace.id, call.id, 16, DEFAULT_JOURNAL_PART_MAX_BYTES, {
        signal: input.abortSignal,
      });
      return journalState.call;
    };
    const markJournalCallSent = async () => {
      if (!journalState.call || !this.executionJournal) return;
      await this.executionJournal.markModelCallSent(journalState.call.id);
      journalState.call = await this.executionJournal.getModelCall(journalState.call.id);
    };
    const persistPreparedContext = async (contextSnapshot: Record<string, unknown>) => {
      await this.captureTraceContext(input.taskId, persistedStepId, journalState.call?.id ?? null, {
        ...contextSnapshot,
        requestMetadata: {
          ...((contextSnapshot.requestMetadata as Record<string, unknown> | undefined) ?? {}),
          ...(input.context ? { workspace: input.context } : {}),
          ...(input.attachments?.length ? { attachments: input.attachments } : {}),
          prompt: { original: resolvedPrompt.originalPrompt, effective: resolvedPrompt.prompt },
          ...(resolvedPrompt.appliedCommandProvenance ? { appliedCommand: resolvedPrompt.appliedCommandProvenance } : {}),
        },
      });
      if (!persistedStepId) return;
      try {
        await this.updateStepUseCase.execute({ id: persistedStepId, executionContext: contextSnapshot });
      } catch (updateErr) {
        this.logger.error(`Failed to update execution context for step ${persistedStepId}: ${updateErr}`);
      }
    };

    const capturedSendTasks: import('@/server/lilka/tasks/domain/types/task.types').SendTaskHandoff[] = [];

    try {
      const isSystemOneStep = isSystemOneCognitiveKind(agent);
      const [memoryContext, preparedKnowledge] = isSystemOneStep
        ? [{}, { context: '', citations: [] }]
        : await Promise.all([
            this.memoryContext.buildContext({
              userProfileId: privateMemoryPrincipal ?? undefined,
              projectId: taskProjectId,
              conversationId: null,
              query: input.input,
              agent,
              abortSignal: input.abortSignal,
              traceId: taskTrace?.id,
            }),
            capturedContext?.hasKnowledge || stationHarness?.knowledge === false
              ? Promise.resolve({ context: '', citations: [] })
              : prepareKnowledgeContext(this.knowledgeContext, {
                  agentId: step.agentId as UUID,
                  projectId: (input.projectId ?? null) as UUID | null,
                  query: input.input,
                  agent,
                  abortSignal: input.abortSignal,
                  traceId: taskTrace?.id,
                }),
          ]);
      const linkedKnowledgeContext = preparedKnowledge.context;
      const runsAsInheritedSystemOne = isSystemOneStep && executionSequence.length === 0;
      if (
        isSystemOneStep &&
        executionSequence.length > 0 &&
        (executionSequence[0].type !== 'model' || executionSequence[0].entity.interactionKind !== 'choice')
      ) {
        throw new Error('System 1 agents only support choice decision models.');
      }
      if (executionSequence.length === 0 && !runsAsInheritedSystemOne) {
        throw new Error(`Agent ${agent.id} has no execution backend configured`);
      }
      const effectiveSequence: ResolvedExecutionEntry[] = runsAsInheritedSystemOne
        ? [
            {
              type: 'model',
              id: 'system1:inherited' as UUID,
              entity: { id: 'system1:inherited', interactionKind: 'choice', name: 'System 1 (default)' },
            } as ResolvedExecutionEntry,
          ]
        : executionSequence;

      const { skills } = stationCapabilities(await this.capabilityResolver.resolve(step.agentId as UUID, taskProjectId ?? undefined), stationHarness);

      // Track the model entity that actually ran for cost calculation
      let usedModelEntity: ModelEntity | null | undefined;
      let lastError: unknown;
      continuationState = this.fallbackContinuation.createEmpty();

      let sequenceIndex = 0;
      let sameModelRetry = 0;
      let backendAttempt = 0;

      while (sequenceIndex < effectiveSequence.length) {
        const entry = effectiveSequence[sequenceIndex];
        backendAttempt += 1;
        partialText = '';
        partialStreamParts.length = 0;
        attemptStepUsage = new StepUsageAccumulator();
        const nextEntry = sequenceIndex < effectiveSequence.length - 1 ? effectiveSequence[sequenceIndex + 1] : undefined;
        const entryName =
          entry.type === 'acp' ? entry.entity.name : entry.entity.provider?.name ? `${entry.entity.provider.name} / ${entry.entity.name}` : entry.entity.name;
        const attemptController = new AbortController();
        const attemptSignal = input.abortSignal ? AbortSignal.any([input.abortSignal, attemptController.signal]) : attemptController.signal;
        const continuationHandoff = this.fallbackContinuation.toHandoff(continuationState);
        const runtimeAgencyContext = this.fallbackContinuation.appendToConversationContext(agencyContext, continuationHandoff) ?? agencyContext;

        try {
          await startJournalAttempt(backendAttempt, entry.type, entry.type === 'model' ? entry.entity.id : entry.entity.name);
          if (entry.type === 'acp') {
            usedModelEntity = null;
            await markJournalCallSent();
            resultStream = this.acpStream.generateStream({
              stationHarness,
              transcriptRetention: taskTrace ? transcriptRetention : undefined,
              resolveJournalTranscript,
              memoryPrincipal: privateMemoryPrincipal,
              agent: { ...agent, systemPrompt, acpProvider: entry.entity },
              engine: { kind: 'acp', id: entry.entity.id },
              traceId: taskTrace?.id,
              modelCallId: journalState.call?.id,
              history: [],
              userPrompt: [taskPrompt, ...explicitSkillDelivery(parsedPrompt).content].filter(Boolean).join('\n\n'),
              suppliedSkillIds: explicitSkillDelivery(parsedPrompt).skillIds,
              workspaceCwd: input.context?.currentPath,
              projectId: input.projectId ?? undefined,
              abortSignal: attemptSignal,
              skills,
              permittedMcps: this.resolvePermittedMcps(agent),
              agencyContext: runtimeAgencyContext,
              memoryContext,
              sessionContext: capturedContext?.instructions ?? undefined,
              conversationContext: capturedContext?.turnContext ?? undefined,
              knowledgeContext: linkedKnowledgeContext,
              taskMissionContext,
              contextWindowCapTokens: userSettings.contextWindowCapTokens,
              taskId: input.taskId,
              stepId: persistedStepId,
              generationRunId,
              orchestration: {
                collaborationProtocolVersion: input.collaborationProtocolVersion ?? 1,
                canExitSubagency: completionMode === 'subagency_terminal',
                continuousLoop,
                completionMode,
                stepVisitId: input.stepVisitId,
                terminalStep: completionMode === 'task_terminal',
                finalStepId: step.finalStepId ?? null,
                failStepId: step.failStepId ?? null,
                allowedNextStepIds: effectiveAllowedNextStepIds,
                stepCatalog,
                postTaskComment: async (commentInput) => {
                  if (!this.taskComments) throw new Error('TASK_COMMENTS_UNAVAILABLE');
                  const comment = await this.taskComments.append({
                    taskId: input.taskId,
                    stepId: persistedStepId,
                    stepVisitId: input.stepVisitId,
                    body: commentInput.body,
                    evidence: commentInput.evidence,
                    authorType: 'agent',
                    authorId: step.agentId,
                    authorName: agent.name,
                  });
                  return { success: true, commentId: comment.id, createdAt: comment.createdAt.toISOString() };
                },
                listTaskComments: async (commentInput) => {
                  if (!this.taskComments) throw new Error('TASK_COMMENTS_UNAVAILABLE');
                  const page = await this.taskComments.list({
                    taskId: input.taskId,
                    ...commentInput,
                  });
                  return {
                    comments: page.comments.map((comment) => ({
                      id: comment.id,
                      taskId: comment.taskId,
                      stepId: comment.stepId ?? null,
                      attempt: comment.attempt ?? null,
                      authorType: comment.authorType,
                      authorName: comment.authorName ?? null,
                      body: comment.body,
                      evidence: comment.evidence ?? [],
                      executionScope: comment.executionScope ?? null,
                      createdAt: comment.createdAt.toISOString(),
                    })),
                    nextCursor: page.nextCursor,
                  };
                },
              },
              acpCommand: entry.entity.command,
              acpArgs: entry.entity.args?.length ? JSON.stringify(entry.entity.args) : null,
              acpEnv: entry.entity.envData ? JSON.stringify(entry.entity.envData) : null,
              onContextReady: persistPreparedContext,
            });
          } else {
            // Model entry
            usedModelEntity = runsAsInheritedSystemOne ? null : entry.entity;
            if ((entry.entity.interactionKind === 'choice' || runsAsInheritedSystemOne) && this.decisionExplorationStream) {
              const objective = parsedPrompt
                .map((part) => (part.type === 'text' ? part.text : part.type === 'file' ? `[file: ${part.path ?? part.name ?? 'attachment'}]` : ''))
                .filter(Boolean)
                .join('\n')
                .trim();
              const resolvedCaps = stationCapabilities(await this.capabilityResolver.resolve(agent.id, input.projectId as UUID | undefined), stationHarness);
              const permittedMcpNames = resolvedCaps.toolPermissions.flatMap((p) =>
                (p.kind === ToolCallPermissionKind.MCP || (!p.kind && Boolean(p.mcp))) && p.mcp?.name ? [p.mcp.name] : [],
              );
              resultStream = this.decisionExplorationStream.generateStream({
                agent,
                model: runsAsInheritedSystemOne ? null : entry.entity,
                objective: objective || input.userPrompt || '',
                workspaceRoot: input.context?.currentPath ?? null,
                projectId: input.projectId ?? null,
                permittedMcpNames,
                abortSignal: attemptSignal,
                onProviderRequest: markJournalCallSent,
              });
            } else {
              const handoffHistory = this.fallbackContinuation.prependHandoffHistory([], continuationHandoff);
              const forceSendTaskOnly =
                (input.forceSendTaskHandoff || input.forceCompletionMode) && completionMode !== 'quality_gate' && completionMode !== 'parallel_branch';
              resultStream = this.aiContract.generateStream({
                stationHarness,
                transcriptRetention: taskTrace ? transcriptRetention : undefined,
                resolveJournalTranscript,
                userProfileId: privateMemoryPrincipal ?? undefined,
                projectId: input.projectId ?? undefined,
                traceId: taskTrace?.id,
                agent: { ...agent, systemPrompt, fallbackModels: [] },
                userSettings,
                parsedPrompt,
                history: handoffHistory,
                model: entry.entity,
                context: input.context,
                agencyContext: runtimeAgencyContext,
                memoryContext,
                sessionContext: capturedContext?.instructions ?? undefined,
                conversationContext: capturedContext?.turnContext ?? undefined,
                knowledgeContext: linkedKnowledgeContext,
                taskMissionContext,
                taskId: input.taskId,
                generationRunId,
                taskContext: {
                  taskId: input.taskId,
                  stepId: step.id ?? null,
                  agencyId: step.agencyId ?? null,
                  canExitSubagency: completionMode === 'subagency_terminal',
                  continuousLoop,
                  completionMode,
                  stepVisitId: input.stepVisitId,
                  finalStepId: step.finalStepId ?? null,
                  failStepId: step.failStepId ?? null,
                  allowedNextStepIds: effectiveAllowedNextStepIds,
                  stepCatalog,
                  terminalStep: completionMode === 'task_terminal',
                  resolveStepExecutions: input.resolveStepExecutions,
                  onSendTaskCaptured: (handoff) => {
                    capturedSendTasks.push({
                      ...handoff,
                      label: normalizeAgencyOutcomeLabel(handoff.label),
                    });
                  },
                },
                abortSignal: attemptSignal,
                modelCallId: journalState.call?.id,
                preferNonStreaming:
                  sameModelRetry > 0 && !isLocalOrLoopbackProvider({ providerName: entry.entity.provider?.name, baseUrl: entry.entity.provider?.baseUrl }),
                onProviderRequest: markJournalCallSent,
                streamControls: forceSendTaskOnly
                  ? {
                      toolChoice: 'required',
                      activeTools: ['send_task'],
                      hasCapturedSendTask: () => capturedSendTasks.length > 0,
                    }
                  : {
                      hasCapturedSendTask: () => capturedSendTasks.length > 0,
                    },
                onContextReady: persistPreparedContext,
                onProviderRequestBody: async (payload) => {
                  if (!taskTrace?.id || !this.executionTraces) return;
                  await this.executionTraces.attachProviderTransportRequest(taskTrace.id, {
                    modelCallId: journalState.call?.id ?? null,
                    ...payload,
                  });
                },
              });
            }
          }

          completedGeneration = await this.streamCollector.collect(
            withStreamIdleTimeout(resultStream as AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown>, {
              backend: entryName,
              timeoutMs: userSettings.defaultTimeout,
              firstChunkTimeoutMs: resolveFirstChunkTimeoutMs(userSettings.defaultTimeout, {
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
            }),
            async (chunk) => {
              this.streamIdlePauseTracker.observeStreamChunk(generationRunId, chunk as { type: string; toolCallId?: unknown });
              observedMetrics.capture(chunk);
              attemptStepUsage.capture(chunk);
              persistIncrementalTaskStepUsage(this.executionJournal, journalState.call?.id, attemptStepUsage, chunk.type);
              const safeChunk = isNonJournaledStreamPartType(chunk.type) ? chunk : pruneStreamChunk(chunk);
              if (!isNonJournaledStreamPartType(safeChunk.type)) {
                if (!isEphemeralStreamPartType(safeChunk.type)) {
                  (taskTrace && transcriptRetention ? transcriptRetention : runRetention).append(observedStreamParts, safeChunk as StoredStreamPart);
                }
                await journalState.buffer?.append(safeChunk);
                if (!isEphemeralStreamPartType(safeChunk.type) && safeChunk.type !== 'text-delta')
                  (taskTrace && transcriptRetention ? transcriptRetention : runRetention).append(partialStreamParts, safeChunk as StoredStreamPart);
              }
              this.messageStream.publishTaskChunk(input.taskId, streamStepId, safeChunk);
              input.onChunk?.(safeChunk);
            },
            (text) => {
              partialText += text;
            },
          );
          break;
        } catch (error) {
          this.streamIdlePauseTracker?.clearInFlightTools?.(generationRunId);
          lastError = error;
          if (!input.abortSignal?.aborted) await journalState.buffer?.flush();
          if (journalState.call) {
            const closeStatus = input.abortSignal?.aborted ? 'cancelled' : 'failed';
            await this.executionJournal?.closeModelCall(journalState.call.id, closeStatus, attemptStepUsage.buildInterruptedPayload(error, backendAttempt));
          }
          if (error instanceof StreamIdleTimeoutError && taskTrace) {
            await this.executionTraces?.appendExecutionEvent(taskTrace.id, {
              type: 'model.stream.idle_timeout',
              source: 'model',
              modelCallId: journalState.call?.id ?? null,
              idempotencyKey: `task-model-idle-timeout:${userTaskMessage.id}:${backendAttempt}`,
              payload: {
                backend: error.backend,
                timeoutMs: error.timeoutMs,
                phase: error.phase,
                lastEventAt: error.lastEventAt?.toISOString() ?? null,
              },
            });
          }
          if (shouldRetrySameTaskModel(entry.type, sameModelRetry, Boolean(input.abortSignal?.aborted), error)) {
            const delayMs = computeTransientRetryDelayMs(sameModelRetry);
            if (await sleepWithAbort(delayMs, input.abortSignal)) {
              continuationState = this.fallbackContinuation.mergeAttempt(
                continuationState,
                partialText,
                transcriptRetention?.externalized ? await resolveJournalTranscript() : partialStreamParts,
                { name: entryName, type: entry.type, reason: this.errorMessage(error) },
              );
              this.acpUserPromptCoordinator.cancelPending(generationRunId);
              this.subagentDialogueCoordinator?.cancelAll(generationRunId, 'cancelled');
              sameModelRetry += 1;
              this.logger.warn(
                `[task-step:transient-retry] agent="${agent.name}" backend="${entryName}" retry=${sameModelRetry}/${MAX_TRANSIENT_SAME_MODEL_RETRIES} reason="${this.errorMessage(error)}"`,
              );
              continue;
            }
          }
          const canRetry =
            !input.abortSignal?.aborted &&
            !this.isAbortError(error) &&
            nextEntry !== undefined &&
            nextEntry.type === 'model' &&
            this.isRetryableError(error, entry.type);
          if (canRetry) {
            continuationState = this.fallbackContinuation.mergeAttempt(
              continuationState,
              partialText,
              transcriptRetention?.externalized ? await resolveJournalTranscript() : partialStreamParts,
              {
                name: entryName,
                type: entry.type,
                reason: this.errorMessage(error),
              },
            );
            this.acpUserPromptCoordinator.cancelPending(generationRunId);
            this.subagentDialogueCoordinator?.cancelAll(generationRunId, 'cancelled');
            const mergedParts = continuationState.partialStreamParts;
            const hadToolActivity = mergedParts.some((part) => part.type === 'tool-call' || part.type === 'tool-result' || part.type === 'tool-error');
            const fallbackEvent = {
              type: 'provider-fallback' as const,
              from: entryName,
              to: nextEntry.entity.provider?.name ? `${nextEntry.entity.provider.name} / ${nextEntry.entity.name}` : nextEntry.entity.name,
              providerType: 'model' as const,
              reason: this.errorMessage(error),
              hadToolActivity,
              continuationPartsCount: mergedParts.length,
            };
            this.messageStream.publishTaskChunk(input.taskId, streamStepId, fallbackEvent);
            input.onChunk?.(fallbackEvent);
            if (taskTrace) {
              await this.executionTraces?.appendExecutionEvent(taskTrace.id, {
                type: 'model.continuation_handoff',
                source: 'model',
                modelCallId: journalState.call?.id ?? null,
                idempotencyKey: `task-continuation-handoff:${userTaskMessage.id}:${backendAttempt}`,
                payload: {
                  from: entryName,
                  to: fallbackEvent.to,
                  providerType: nextEntry?.type ?? 'model',
                  partialTextLength: continuationState.partialText.length,
                  streamPartsCount: mergedParts.length,
                  hadToolActivity,
                },
              });
              await this.executionTraces?.appendExecutionEvent(taskTrace.id, {
                type: 'model.fallback',
                source: 'model',
                modelCallId: journalState.call?.id ?? null,
                idempotencyKey: `task-model-fallback:${userTaskMessage.id}:${backendAttempt}`,
                payload: fallbackEvent,
              });
            }
            this.logger.warn(
              `[task-step:unified-fallback] agent="${agent.name}" failedBackend="${entry.type === 'acp' ? entry.entity.name : entry.entity.name}" (${entry.type}) reason="${this.errorMessage(error)}"`,
            );
            sequenceIndex += 1;
            sameModelRetry = 0;
            continue;
          }
          throw error;
        }
      }

      if (!completedGeneration) {
        throw lastError instanceof Error ? lastError : new Error(`All execution backends failed for agent ${agent.id}`);
      }

      const generation: AssistantGenerationResult = {
        ...completedGeneration,
        providerMetadata: {
          ...completedGeneration.providerMetadata,
          lilkaGenerationMetrics: observedMetrics.result(completedGeneration.providerMetadata?.lilkaGenerationMetrics),
        },
        text: `${continuationState.partialText}${completedGeneration.text}`,
        streamParts: mergePersistableStreamParts(
          observedStreamParts.length ? observedStreamParts : [...continuationState.partialStreamParts, ...completedGeneration.streamParts],
        ),
      };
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
          this.messageStream.publishTaskChunk(input.taskId, streamStepId, warning);
        }
      }
      await journalState.buffer?.flush();
      const controlParts = generation.streamParts;
      if (transcriptRetention?.externalized && taskTrace && this.transcriptSources) {
        const captured = await this.transcriptSources.capture(taskTrace.id, transcriptOwner, (value) => retainTranscriptValue(runRetention, value));
        generation.streamParts = captured.streamParts;
        if (journalTranscriptReferenceFromParts(captured.streamParts) && captured.anchor) generation.journalTranscriptAnchor = captured.anchor;
      }

      const streamError = controlParts.find((part) => part.type === 'error') as { error?: unknown } | undefined;
      if (!generation.text.trim() && streamError) {
        const rawError = streamError.error;
        const message =
          typeof rawError === 'string'
            ? rawError
            : rawError instanceof Error
              ? rawError.message
              : rawError && typeof rawError === 'object' && typeof (rawError as { message?: unknown }).message === 'string'
                ? (rawError as { message: string }).message
                : 'Model generation failed';
        throw new Error(`Task step "${step.name}" failed: ${message}`);
      }

      // Use the model that actually ran for cost calculation; ACP runs preserve their own usage/cost metadata.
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
        generationRunId,
        userPrompt: input.userPrompt ?? input.input,
        generation,
      });
      if (agent.ioProfile && AgentIoProfileSchema.safeParse(agent.ioProfile).data?.outputContract) {
        const accepted = acceptSpecializedOutputForConsumer(agent.ioProfile, generation.text);
        if (!accepted.ok) throw new Error(`${accepted.code}: ${accepted.message}`);
      }

      const assistantMessage = await this.messagesRepository.createAssistantTaskMessage(
        input.taskId as UUID,
        persistedStepId,
        generation,
        activeAccountId as UUID | null,
        {
          id: assistantId,
          lifecycleStatus: 'completed',
          executionId: taskTrace?.id ?? null,
          modelCallId: generation.journalTranscriptAnchor?.modelCallId ?? journalState.call?.id ?? null,
          at: new Date(),
        },
      );
      assistantPersisted = true;
      if (journalState.call && taskTrace) {
        await this.executionJournal?.correlateMessage(journalState.call.id, assistantMessage.id);
        await this.executionJournal?.closeModelCall(
          journalState.call.id,
          'completed',
          attemptStepUsage.buildCompletedPayload(generation.finishReason, generation.usage),
        );
        const persistedCall = await this.executionJournal?.getModelCall(journalState.call.id);
        await this.messagesRepository.updateMessage(assistantMessage.id, {
          executionId: taskTrace.id,
          modelCallId: generation.journalTranscriptAnchor?.modelCallId ?? journalState.call.id,
          generationStartedAt: persistedCall?.sentAt ?? journalState.call.preparedAt,
        });
      }
      assistantPersisted = true;

      this.logger.info(
        `Generated task message stream: ${JSON.stringify({ taskId: input.taskId, textLength: generation.text.length, streamParts: generation.streamParts.length })}`,
      );

      const directSendTasks = controlParts
        .filter((part): part is SendTaskStreamPart => this.isSendTaskStreamPart(part) && hasSuccessfulCorrelatedToolResult(controlParts, part, 'send_task'))
        .map((part) => {
          const observations = optionalTrimmedText(part.input.observations);
          const artifacts = optionalArtifactsList(part.input.artifacts);
          const verification = optionalTrimmedText(part.input.verification);
          const walkthrough = optionalTrimmedText(part.input.walkthrough);
          return {
            instruction: typeof part.input.instruction === 'string' ? part.input.instruction : '',
            targetStepId: typeof part.input.targetStepId === 'string' ? part.input.targetStepId : null,
            label: normalizeAgencyOutcomeLabel(part.input.label),
            ...(observations ? { observations } : {}),
            ...(artifacts ? { artifacts } : {}),
            ...(verification ? { verification } : {}),
            ...(walkthrough ? { walkthrough } : {}),
          };
        });

      const sendTasks: import('@/server/lilka/tasks/domain/types/task.types').SendTaskHandoff[] = [...directSendTasks];
      const seenSendTaskKeys = new Set(sendTasks.map((item) => `${item.targetStepId ?? ''}:${item.label ?? ''}:${item.instruction}`));
      for (const captured of capturedSendTasks) {
        const key = `${captured.targetStepId ?? ''}:${captured.label ?? ''}:${captured.instruction}`;
        if (seenSendTaskKeys.has(key)) continue;
        seenSendTaskKeys.add(key);
        sendTasks.push(captured);
      }

      const blockedSendTaskReason = sendTasks.length === 0 ? findLastBlockedSendTaskReason(controlParts) : undefined;
      return {
        messageId: assistantMessage.id,
        output: generation.text,
        usage: generation.usage,
        sendTasks,
        ...(blockedSendTaskReason ? { blockedSendTaskReason } : {}),
      };
    } catch (error) {
      await journalState.buffer?.settleFailure(error);
      const runCancelled = Boolean(input.abortSignal?.aborted || this.isAbortError(error));
      if (journalState.call)
        await this.executionJournal
          ?.closeModelCall(journalState.call.id, runCancelled ? 'cancelled' : 'failed', attemptStepUsage.buildInterruptedPayload(error))
          .catch(() => undefined);
      await this.recordTraceFailure(input.taskId, persistedStepId, error);
      if (
        !assistantPersisted &&
        (partialText.trim().length > 0 || partialStreamParts.length > 0 || continuationState.partialStreamParts.length > 0 || error instanceof Error)
      ) {
        let interrupted: AssistantGenerationResult = {
          text: `${continuationState.partialText}${partialText}` || this.errorMessage(error),
          streamParts: mergePersistableStreamParts([...continuationState.partialStreamParts, ...partialStreamParts]),
        };
        if (taskTrace && this.transcriptSources) {
          const captured = await this.transcriptSources.capture(taskTrace.id, transcriptOwner, (value) => retainTranscriptValue(runRetention, value));
          interrupted = {
            text: captured.text,
            streamParts: captured.streamParts,
            ...(journalTranscriptReferenceFromParts(captured.streamParts) && captured.anchor ? { journalTranscriptAnchor: captured.anchor } : {}),
          };
        }
        await this.messagesRepository.createAssistantTaskMessage(input.taskId as UUID, persistedStepId, interrupted, activeAccountId as UUID | null, {
          id: assistantId,
          lifecycleStatus: runCancelled ? 'cancelled' : 'failed',
          executionId: taskTrace?.id ?? null,
          modelCallId: interrupted.journalTranscriptAnchor?.modelCallId ?? journalState.call?.id ?? null,
          at: new Date(),
        });
      }
      this.logger.error(`Failed to generate task message stream: ${JSON.stringify({ taskId: input.taskId, error: this.errorMessage(error) })}`);
      throw error;
    } finally {
      this.streamIdlePauseTracker.clear(generationRunId);
      try {
        if (resultStream?.return) await resultStream.return(undefined as never);
      } finally {
        runRetention.clear();
        transcriptRetention?.clear();
        contextOwner.close();
        observedStreamParts.length = 0;
        partialStreamParts.length = 0;
      }
    }
  }

  private shouldInheritOriginModel(agent: AgentEntity, baseCount: number): boolean {
    return baseCount === 0 || agent.lilkaFreeRouting === true;
  }

  private async resolveInheritedModelEntry(originModelId: string | undefined): Promise<ResolvedExecutionEntry[] | null> {
    if (!originModelId || !this.modelsRepository) return null;
    const model = await this.modelsRepository.findById(originModelId).catch(() => null);
    return model ? [{ type: 'model', id: model.id as UUID, entity: model }] : null;
  }

  private async resolveOriginAgentEntries(originAgentId: string | undefined): Promise<ResolvedExecutionEntry[] | null> {
    if (!originAgentId) return null;
    const originAgent = await this.agentService.queryAgentById(originAgentId).catch(() => null);
    if (!originAgent) return null;
    const inherited = resolveAgentExecutionEntries(originAgent);
    return inherited.length > 0 ? inherited : null;
  }

  private async resolveTaskStepExecutionSequence(agent: AgentEntity, context?: WorkspaceContext): Promise<ResolvedExecutionEntry[]> {
    const base = resolveAgentExecutionEntries(agent);
    if (this.shouldInheritOriginModel(agent, base.length)) {
      const inheritedModel = await this.resolveInheritedModelEntry(context?.originModelId);
      if (inheritedModel) return inheritedModel;
    }
    if (base.length === 0) {
      const originEntries = await this.resolveOriginAgentEntries(context?.originAgentId);
      if (originEntries) return originEntries;
    }
    return base;
  }

  private async captureTraceContext(taskId: string, stepId: UUID | null, modelCallId: string | null, context: unknown): Promise<void> {
    if (!this.executionTraces) return;
    try {
      const compactContext =
        context && typeof context === 'object' && !Array.isArray(context)
          ? Object.fromEntries(
              Object.entries(context).filter(
                ([, value]) => value !== null && value !== undefined && value !== '' && (!Array.isArray(value) || value.length > 0),
              ),
            )
          : context;
      await this.executionTraces.captureTaskContext(taskId, { stepId, modelCallId, context: compactContext });
    } catch (error) {
      this.logger.warn(`Failed to persist context snapshot for task ${taskId}: ${this.errorMessage(error)}`);
    }
  }

  private async recordTraceFailure(taskId: string, stepId: UUID | null, error: unknown): Promise<void> {
    if (!this.executionTraces) return;
    try {
      await this.executionTraces.appendTaskEvent(taskId, {
        type: 'model.failed',
        source: 'model',
        payload: { taskId, stepId, error },
      });
    } catch (traceError) {
      this.logger.warn(`Failed to persist model failure trace for task ${taskId}: ${this.errorMessage(traceError)}`);
    }
  }

  private formatTaskPrompt(input: { userPrompt: string; inputSource?: 'user-input' | 'previous-step-output' }): string {
    if (input.inputSource === 'user-input') {
      return input.userPrompt;
    }
    return input.userPrompt.trim();
  }

  private formatAgencySystemContext(input: {
    baseSystemPrompt?: string | null;
    taskTitle?: string | null;
    stepId?: string | null;
    stepName?: string;
    stepDescription?: string | null;
    stepKind?: import('@/server/shared/constants/step-kind.constants').StepKind;
    stepAttempt?: number;
    stepMaxAttempts?: number;
    entryStepId?: string | null;
    lineTopologySteps?: import('@/server/lilka/tasks/domain/types/task.types').LineTopologyStepSummary[];
    upstreamRecords?: UpstreamTrailRecord[];
    agencyWorkflow?: AgencyWorkflowPromptContext | null;
    allowedNextStepIds?: string[];
    finalStepId?: string | null;
    failStepId?: string | null;
    completionMode: import('@/server/lilka/tasks/domain/types/task.types').AgencyCompletionMode;
    continuousLoop?: boolean;
    parallelBranch: boolean;
    protocolNudge?: boolean;
  }): string {
    const roleInstructions = input.stepDescription?.trim();
    const normalizedBasePrompt = input.baseSystemPrompt?.replace(/\s+/g, ' ').trim().toLocaleLowerCase() ?? '';
    const normalizedRoleInstructions = roleInstructions?.replace(/\s+/g, ' ').trim().toLocaleLowerCase() ?? '';
    const includeRoleInstructions = Boolean(roleInstructions) && !normalizedBasePrompt.includes(normalizedRoleInstructions);

    const operational = buildAgencyOrchestrationOperationalBlock({
      completionMode: input.completionMode,
      finalStepId: input.finalStepId,
      failStepId: input.failStepId,
      protocolNudge: input.protocolNudge,
    });

    const topologySteps = toTopologySummaries(input.lineTopologySteps, input.agencyWorkflow);
    if (!input.agencyWorkflow && topologySteps.length === 0) {
      const roleLine = roleInstructions ? `Role: ${input.stepName ?? 'Agent'}${includeRoleInstructions ? `\nInstructions: ${roleInstructions}` : ''}` : '';
      return [roleLine, operational].filter(Boolean).join('\n\n');
    }

    const lineContext = buildLineContextBlock({
      lineName: input.agencyWorkflow?.name ?? 'Line',
      lineGoal: input.agencyWorkflow?.description ?? '',
      taskTitle: input.taskTitle,
      currentStepId: input.stepId,
      currentStepName: input.stepName ?? 'Agent',
      currentStepDescription: includeRoleInstructions ? roleInstructions : null,
      stepKind: input.stepKind,
      completionMode: input.completionMode,
      continuousLoop: input.continuousLoop,
      parallelBranch: input.parallelBranch,
      attempt: input.stepAttempt,
      maxAttempts: input.stepMaxAttempts,
      entryStepId: input.entryStepId,
      finalStepId: input.finalStepId,
      failStepId: input.failStepId,
      allowedNextStepIds: input.allowedNextStepIds,
      topologySteps,
      upstreamRecords: input.upstreamRecords,
    });

    return `${lineContext}\n\n${operational}`;
  }

  private async resolveStepContext(input: {
    taskId?: string;
    stepId?: string | null;
    agentId?: string | null;
    agencyId?: string | null;
    stepName?: string;
    stepDescription?: string | null;
  }): Promise<StepContextWithWorkflow> {
    if (input.taskId && input.stepId) {
      const frozen = await this.memoryEngineSnapshot?.stepContext(input.taskId, input.stepId);
      if (frozen) return frozen;
    }
    if (input.stepId) return this.stepContextService.queryTaskStepContext(input.stepId);
    if (!input.agentId) throw new Error('Task agent execution requires agentId when stepId is not provided');
    return {
      id: `agent:${input.agentId}`,
      name: input.stepName ?? 'Agent task',
      description: input.stepDescription ?? null,
      agentId: input.agentId,
      agentName: null,
      agencyId: input.agencyId ?? null,
      allowedNextStepIds: [],
    };
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }

  private isRetryableError(error: unknown, backendType: 'acp' | 'model'): boolean {
    if (backendType === 'acp') return false;
    if (error instanceof StreamIdleTimeoutError) return true;
    if (this.isAbortError(error)) return false;
    return backendType === 'model';
  }

  private isAbortError(error: unknown): boolean {
    if (error instanceof DOMException && error.name === 'AbortError') return true;
    if (!error || typeof error !== 'object') return false;
    const record = error as { name?: unknown; code?: unknown; cause?: unknown };
    return record.name === 'AbortError' || record.code === 'ABORT_ERR' || (record.cause !== error && this.isAbortError(record.cause));
  }

  private resolvePermittedMcps(agent: AgentEntity): AcpPermittedMcp[] {
    return (agent.toolCallPermissions ?? []).flatMap((permission) => {
      if (permission.kind !== ToolCallPermissionKind.MCP || !permission.mcp) return [];
      const mcp = permission.mcp;
      return [{ name: mcp.name, transport: mcp.transport, command: mcp.command, args: mcp.args, url: mcp.url, envData: mcp.envData }];
    });
  }

  private isSendTaskStreamPart(part: StoredStreamPart): part is SendTaskStreamPart {
    if (part.type !== 'tool-call' || part.toolName !== 'send_task') return false;
    return Boolean(part.input && typeof part.input === 'object');
  }

  private parseContentParts(content: StreamContentPart[], textOverride: string): ParsedUserPrompt[] {
    let replacedText = false;
    const parts = content.map((part) => {
      if (part.type === 'text') {
        if (!replacedText) {
          replacedText = true;
          return { type: 'text' as const, text: textOverride };
        }
        return { type: 'text' as const, text: part.text };
      }
      return {
        type: 'file' as const,
        mediaType: part.mimeType,
        url: part.type === 'image' ? (part.dataUrl ?? '') : `attachment://${part.attachmentId}`,
        delivery: 'text' as const,
        dataUrl: part.type === 'image' ? part.dataUrl : undefined,
        textPreview: part.type === 'file' ? part.textPreview : undefined,
        name: part.name,
        path: part.path,
        size: part.size,
      };
    });
    return replacedText ? parts : [{ type: 'text' as const, text: textOverride }, ...parts];
  }
}

type StreamContentPart =
  | { type: 'text'; text: string }
  | {
      type: 'image' | 'file';
      attachmentId: string;
      name: string;
      mimeType: string;
      size: number;
      dataUrl?: string;
      textPreview?: string;
      path?: string;
      delivery?: 'native' | 'text';
    };
