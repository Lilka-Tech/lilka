import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { CognitiveRuntimeTurnCoordinator } from '@/server/lilka/cognitive-runtime/application/services/cognitive-runtime-turn-coordinator.service';
import { DecisionTelemetryService } from '@/server/lilka/cognitive-runtime/application/services/decision-telemetry.service';
import { resolveMemoryCandidates, resolveSubagentCandidates } from '@/server/lilka/cognitive-runtime/application/services/runtime-state-candidate-resolver';
import {
  canFallbackCognitiveLoop,
  cognitiveFallbackTrigger,
  hasPublishedCognitiveOutput,
} from '@/server/lilka/cognitive-runtime/domain/services/cognitive-fallback';
import { CognitiveOperationUnsupportedError } from '@/server/lilka/cognitive-runtime/domain/services/cognitive-operation-error';
import { resolveExecutionStrategy } from '@/server/lilka/cognitive-runtime/domain/services/execution-strategy';
import { WORKFLOW_TRANSITION_CONTINUE, type WorkflowTransitionCandidate } from '@/server/lilka/cognitive-runtime/domain/types/decision.types';
import { ExecutionJournalService } from '@/server/lilka/execution-traces/application/services/execution-journal.service';
import { ExecutionTraceService } from '@/server/lilka/execution-traces/application/services/execution-trace.service';
import { JournalPartBuffer } from '@/server/lilka/execution-traces/application/services/journal-part-buffer';
import type { ExecutionModelCallEntity } from '@/server/lilka/execution-traces/domain/entities/execution-model-call.entity';
import { GuideResolverService } from '@/server/lilka/guides/application/guide-resolver.service';
import type { ResolvedGuideContext } from '@/server/lilka/guides/domain/guide.types';
import type { MemoryContextBundle } from '@/server/lilka/memories/domain/services/memory-context.types';
import { resolvePrivateMemoryPrincipal } from '@/server/lilka/memories/domain/services/private-memory-principal';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { UpdateStepUseCase } from '@/server/lilka/steps/domain/use-cases/update-step.use-case';
import { TaskCommentService } from '@/server/lilka/task-comments/domain/services/task-comment.service';
import { resolveAuthorIdentity } from '@/server/lilka/user-settings/domain/services/author-identity.resolver';
import { AGENCY_FAIL_STEP_NAME, AGENCY_FINAL_STEP_NAME, isAgencyOutcomeLabel } from '@/server/shared/constants/agency-final-step.constants';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { LanguageModelUsageHelper } from '@/server/shared/helpers/language-model-usage.helper';
import { withCognitivePolicy } from '@/server/shared/modules/ai/cognitive-execution-policy';
import { withCognitiveOperationEvents } from '@/server/shared/modules/ai/cognitive-operation-events';
import { isSystem2Forbidden, System1OnlyUnsupportedError, withoutSystem2 } from '@/server/shared/modules/ai/system2-execution-policy';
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
import { CognitiveContextSelectionContract } from '../contracts/cognitive-context-selection.contract';
import { KnowledgeContextContract, prepareKnowledgeContext } from '../contracts/knowledge-context.contract';
import { MemoryContextContract } from '../contracts/memory-context.contract';
import { StepContextContract } from '../contracts/step-context.contract';
import { UserSettingsContract } from '../contracts/user-settings.contract';
import { MessagesRepository } from '../repositories/messages.repository';
import { AcpUserPromptCoordinator } from '../services/acp-user-prompt-coordinator.service';
import { buildAgencyOrchestrationOperationalBlock } from '../services/agency-orchestration-operational';
import { AgentCapabilityResolverService } from '../services/agent-capability-resolver.service';
import { resolveAgentExecutionEntries } from '../services/agent-execution-sequence';
import { AssistantStreamCollectorService } from '../services/assistant-stream-collector.service';
import { resolveEffectiveContextWindow } from '../services/context-window-policy';
import { FallbackContinuationService, type FallbackContinuationState } from '../services/fallback-continuation.service';
import { LocalAttachmentResolverService } from '../services/local-attachment-resolver.service';
import { MessageStreamService } from '../services/message-stream.service';
import { ObservedGenerationMetrics } from '../services/observed-generation-metrics';
import { PromptDirectiveResolverService } from '../services/prompt-directive-resolver.service';
import { buildSendTaskRouteCatalog, type SendTaskRouteCatalogEntry, validateSendTaskRoute } from '../services/send-task-route-validation';
import { StreamIdlePauseTracker } from '../services/stream-idle-pause-tracker.service';
import { StreamIdleTimeoutError, withStreamIdleTimeout } from '../services/stream-idle-timeout';
import { mergePersistableStreamParts } from '../services/stream-part-coalescence';
import { SubagentDialogueCoordinator } from '../services/subagent-dialogue-coordinator.service';
import { hasSuccessfulCorrelatedToolResult } from '../services/task-control-tool-result';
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
  };
};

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
    @Optional() private readonly guideResolver?: GuideResolverService,
    @Optional() @InjectRepository(ProjectEntity) private readonly projects?: Repository<ProjectEntity>,
    @Optional() private readonly subagentDialogueCoordinator?: SubagentDialogueCoordinator,
    @Optional() private readonly cognitiveCoordinator?: CognitiveRuntimeTurnCoordinator,
    @Optional() private readonly cognitiveContextSelection?: CognitiveContextSelectionContract,
    @Optional() private readonly cognitiveTelemetry?: DecisionTelemetryService,
  ) {}

  private static readonly EMPTY_MEMORY_CONTEXT: MemoryContextBundle = {};

  private async shouldInjectMemoryContext(projectId?: string | null): Promise<boolean> {
    if (!projectId || !this.projects) return true;
    const project = await this.projects.findOne({ where: { id: projectId as never }, select: { injectMemoryContext: true } });
    return project?.injectMemoryContext ?? true;
  }

  /**
   * Builds the `workflow_transition` decision candidates strictly from the step's
   * legal `allowedNextStepIds` — any step outside that authorized list is never a
   * candidate, so an illegal transition has no way to surface from System 1 (CR-24, CR-25).
   */
  private buildWorkflowTransitionCandidates(allowedNextStepIds: string[] | undefined, catalog: SendTaskRouteCatalogEntry[]): WorkflowTransitionCandidate[] {
    return (allowedNextStepIds ?? []).map((stepId) => ({
      kind: WORKFLOW_TRANSITION_CONTINUE,
      targetStepId: stepId,
      label: catalog.find((entry) => entry.id === stepId)?.name ?? stepId,
    }));
  }

  /**
   * Revalidates a System-1-materialized workflow transition through the same
   * deterministic `validateSendTaskRoute` guard the real `send_task` tool call uses.
   * Returns `null` when the plan is absent or fails validation — the runtime never
   * trusts System 1 to bypass the sovereign route validator (CR-24).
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
    input: string;
    originalTaskInput?: string;
    inputSource?: 'user-input' | 'previous-step-output';
    content?: StreamContentPart[];
    attachments?: LocalAttachmentRef[];
    context?: WorkspaceContext;
    abortSignal?: AbortSignal;
    canExitSubagency?: boolean;
    terminalStep?: boolean;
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
        startedAt?: string;
        completedAt?: string;
        validation?: { status: string; feedback?: string } | null;
      }>
    >;
  }): Promise<{
    messageId: string;
    output: string;
    usage?: AssistantGenerationResult['usage'];
    sendTasks?: Array<{
      instruction: string;
      targetStepId?: string | null;
      label?: import('@/server/shared/constants/agency-final-step.constants').AgencyOutcomeLabel | null;
    }>;
  }> {
    const step = await this.resolveStepContext(input);
    const agent = await this.agentService.queryAgentById(step.agentId);
    const cognitiveParts: StoredStreamPart[] = [];
    const observedStreamParts: StoredStreamPart[] = [];
    const run = () =>
      withCognitiveOperationEvents(
        { agentId: agent.id },
        (event) => {
          cognitiveParts.push(event);
          observedStreamParts.push(event);
          this.messageStream.publishTaskChunk(input.taskId, step.id, event);
          input.onChunk?.(event);
        },
        () => withCognitivePolicy(agent.cognitivePolicy ?? null, () => this.executeForAgent(input, step, agent, cognitiveParts, observedStreamParts)),
      );
    return isSystem2Forbidden() || resolveExecutionStrategy(agent) === ExecutionStrategy.SYSTEM_1_ONLY ? withoutSystem2(run) : run();
  }

  private async executeForAgent(
    input: Parameters<GenerateTaskStepMessageUseCase['execute']>[0],
    step: Awaited<ReturnType<GenerateTaskStepMessageUseCase['resolveStepContext']>>,
    agent: Awaited<ReturnType<AgentContract['queryAgentById']>>,
    cognitiveParts: StoredStreamPart[],
    observedStreamParts: StoredStreamPart[],
  ): ReturnType<GenerateTaskStepMessageUseCase['execute']> {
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
    let partialText = '';
    const partialStreamParts: StoredStreamPart[] = [];
    const journalState: { call: ExecutionModelCallEntity | null; buffer: JournalPartBuffer | null } = { call: null, buffer: null };
    let assistantPersisted = false;
    let completedGeneration: AssistantGenerationResult | undefined;
    let continuationState: FallbackContinuationState = this.fallbackContinuation.createEmpty();

    const streamStepId = step.id;
    const persistedStepId = input.stepId ? (input.stepId as UUID) : null;
    this.logger.info(
      `Loaded agent for task step message: ${JSON.stringify({ taskId: input.taskId, stepId: step.id, agentId: step.agentId, model: agent.model?.name })}`,
    );

    const resolvedPrompt = await this.promptDirectiveResolver.resolve(
      input.input,
      input.projectId as UUID | null | undefined,
      input.commandId as UUID | null | undefined,
    );

    const taskMissionContext = input.originalTaskInput && input.inputSource !== 'user-input' ? input.originalTaskInput : undefined;
    const taskPrompt = this.formatTaskPrompt({
      userPrompt: resolvedPrompt.prompt,
      inputSource: input.inputSource,
    });

    const model = agent.model;
    const attachmentParts = await this.localAttachmentResolver.resolve(input.attachments ?? [], model);

    const userSettings = await this.userSettingsService.getOrCreateDefault();

    const parsedPrompt = [
      ...(input.content ? this.parseContentParts(input.content, taskPrompt) : this.userPromptParser.parse(taskPrompt)),
      ...resolvedPrompt.parts,
      ...attachmentParts,
    ];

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
    const completionMode = input.completionMode ?? (input.terminalStep ? 'task_terminal' : input.canExitSubagency ? 'subagency_terminal' : 'handoff');
    const stepCatalog = buildSendTaskRouteCatalog({
      agencyWorkflow: step.agencyWorkflow,
      finalStepId: step.finalStepId,
      failStepId: step.failStepId,
    });
    let agencyContext = this.formatAgencySystemContext({
      baseSystemPrompt: agent.systemPrompt,
      stepName: step.name,
      stepDescription: step.description,
      agencyWorkflow: step.agencyWorkflow,
      allowedNextStepIds: step.allowedNextStepIds,
      finalStepId: step.finalStepId,
      failStepId: step.failStepId,
      completionMode,
      parallelBranch: Boolean(step.parallelParentId),
      protocolNudge: Boolean(input.forceSendTaskHandoff || input.forceCompletionMode),
    });

    const taskProjectId = (input.projectId ?? null) as UUID | null;
    let guideContext: ResolvedGuideContext | undefined;
    if (taskProjectId && this.guideResolver) {
      const guideCapabilities = await this.capabilityResolver.resolve(step.agentId as UUID, taskProjectId);
      guideContext = await this.guideResolver.resolve({
        projectId: taskProjectId,
        agentId: step.agentId,
        prompt: input.input,
        paths: [
          input.context?.currentPath,
          input.context?.worktree?.repoPath,
          input.context?.worktree?.worktreePath,
          ...(input.attachments ?? []).map((attachment) => attachment.path),
        ].filter((value): value is string => Boolean(value)),
        tools: guideCapabilities.toolPermissions.flatMap((permission) => (permission.tool?.name ? [permission.tool.name] : [])),
      });
    }
    const taskTrace = await this.executionTraces?.ensureTaskTrace(input.taskId);
    const generationRunId = userTaskMessage.id as UUID;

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
      journalState.buffer = new JournalPartBuffer(this.executionJournal, taskTrace.id, call.id);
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

    try {
      const injectMemory = await this.shouldInjectMemoryContext(taskProjectId);
      let [memoryContext, preparedKnowledge] = await Promise.all([
        injectMemory
          ? this.memoryContext.buildContext({
              userProfileId: privateMemoryPrincipal ?? undefined,
              projectId: taskProjectId,
              conversationId: null,
              query: input.input,
              agent,
              abortSignal: input.abortSignal,
              traceId: taskTrace?.id,
            })
          : Promise.resolve(GenerateTaskStepMessageUseCase.EMPTY_MEMORY_CONTEXT),
        prepareKnowledgeContext(this.knowledgeContext, {
          agentId: step.agentId as UUID,
          projectId: (input.projectId ?? null) as UUID | null,
          query: input.input,
          agent,
          abortSignal: input.abortSignal,
          traceId: taskTrace?.id,
        }),
      ]);
      if (this.cognitiveContextSelection) {
        const selected = await this.cognitiveContextSelection.select({
          agent,
          memoryContext,
          knowledge: preparedKnowledge,
          query: input.input,
          abortSignal: input.abortSignal,
          traceId: taskTrace?.id,
        });
        memoryContext = selected.memoryContext;
        preparedKnowledge = selected.knowledge;
      }
      const linkedKnowledgeContext = preparedKnowledge.context;
      if (!agent.cognitivePolicy && this.cognitiveCoordinator?.shouldParticipate(agent)) {
        const workflowCandidates = this.buildWorkflowTransitionCandidates(step.allowedNextStepIds, stepCatalog);
        const resolvedCapabilities = await this.capabilityResolver.resolve(step.agentId as UUID, (input.projectId ?? undefined) as UUID | undefined);
        try {
          const cognitiveTurn = await this.cognitiveCoordinator.prepareTurn({
            agent,
            goal: input.input,
            availableTools: [],
            availableAgents: resolveSubagentCandidates({ toolPermissions: resolvedCapabilities.toolPermissions }),
            memoryCandidates: resolveMemoryCandidates({
              injectMemory,
              projectId: taskProjectId,
              memoryContext,
              agencyId: step.agencyId ?? undefined,
            }),
            workflowTransitions: workflowCandidates,
            taskId: input.taskId,
            stepId: step.id,
            agencyId: step.agencyId ?? undefined,
            projectId: input.projectId ?? undefined,
            modelCallId: generationRunId,
            traceId: taskTrace?.id,
            toolPermissionCount: resolvedCapabilities.toolPermissions.length,
            abortSignal: input.abortSignal,
          });
          const materializedWorkflow = this.materializeWorkflowSendTask({
            targetStepId: cognitiveTurn.materializedWorkflowTransition?.targetStepId,
            completionMode,
            finalStepId: step.finalStepId,
            failStepId: step.failStepId,
            allowedNextStepIds: step.allowedNextStepIds,
            catalog: stepCatalog,
          });
          if (materializedWorkflow) {
            agencyContext = `${agencyContext}\n\nSystem 1 routing directive: prefer send_task to step "${materializedWorkflow.resolvedStepId}" (${materializedWorkflow.label}) unless it is clearly wrong for the current goal.`;
          }
        } catch (error) {
          this.logger.warn(`Cognitive runtime workflow cycle failed for task ${input.taskId}: ${this.errorMessage(error)}`);
        }
      }
      const executionSequence = resolveAgentExecutionEntries(agent);
      if (executionSequence.length === 0) {
        throw new Error(`Agent ${agent.id} has no execution backend configured`);
      }

      // Track the model entity that actually ran for cost calculation
      let usedModelEntity: ModelEntity | null | undefined;
      const { skills } = await this.capabilityResolver.resolve(step.agentId as UUID);
      let lastError: unknown;
      continuationState = this.fallbackContinuation.createEmpty();

      for (const [index, entry] of executionSequence.entries()) {
        partialText = '';
        partialStreamParts.length = 0;
        const nextEntry = index < executionSequence.length - 1 ? executionSequence[index + 1] : undefined;
        const entryName =
          entry.type === 'acp' ? entry.entity.name : entry.entity.provider?.name ? `${entry.entity.provider.name} / ${entry.entity.name}` : entry.entity.name;
        const attemptController = new AbortController();
        const attemptSignal = input.abortSignal ? AbortSignal.any([input.abortSignal, attemptController.signal]) : attemptController.signal;
        const continuationHandoff = this.fallbackContinuation.toHandoff(continuationState);
        const runtimeAgencyContext = this.fallbackContinuation.appendToConversationContext(agencyContext, continuationHandoff) ?? agencyContext;

        try {
          await startJournalAttempt(
            index + 1,
            isSystem2Forbidden() ? 'system1' : entry.type,
            isSystem2Forbidden() ? (agent.decisionModelId ?? undefined) : entry.type === 'model' ? entry.entity.id : entry.entity.name,
          );
          if (entry.type === 'acp') {
            await markJournalCallSent();
            resultStream = this.acpStream.generateStream({
              agent: { ...agent, systemPrompt },
              engine: { kind: 'acp', id: entry.entity.id },
              traceId: taskTrace?.id,
              modelCallId: journalState.call?.id,
              history: [],
              userPrompt: taskPrompt,
              workspaceCwd: input.context?.currentPath,
              projectId: input.projectId ?? undefined,
              abortSignal: attemptSignal,
              skills,
              permittedMcps: this.resolvePermittedMcps(agent),
              agencyContext: runtimeAgencyContext,
              memoryContext,
              knowledgeContext: linkedKnowledgeContext,
              taskMissionContext,
              guideContext,
              contextWindowCapTokens: userSettings.contextWindowCapTokens,
              taskId: input.taskId,
              stepId: persistedStepId,
              generationRunId,
              orchestration: {
                collaborationProtocolVersion: input.collaborationProtocolVersion ?? 1,
                canExitSubagency: completionMode === 'subagency_terminal',
                completionMode,
                stepVisitId: input.stepVisitId,
                terminalStep: completionMode === 'task_terminal',
                finalStepId: step.finalStepId ?? null,
                failStepId: step.failStepId ?? null,
                allowedNextStepIds: step.allowedNextStepIds,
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
            usedModelEntity = entry.entity;
            const handoffHistory = this.fallbackContinuation.prependHandoffHistory([], continuationHandoff);
            resultStream = this.aiContract.generateStream({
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
              knowledgeContext: linkedKnowledgeContext,
              taskMissionContext,
              guideContext,
              taskId: input.taskId,
              generationRunId,
              taskContext: {
                taskId: input.taskId,
                stepId: step.id ?? null,
                agencyId: step.agencyId ?? null,
                canExitSubagency: completionMode === 'subagency_terminal',
                completionMode,
                stepVisitId: input.stepVisitId,
                finalStepId: step.finalStepId ?? null,
                failStepId: step.failStepId ?? null,
                allowedNextStepIds: step.allowedNextStepIds,
                stepCatalog,
                terminalStep: completionMode === 'task_terminal',
                resolveStepExecutions: input.resolveStepExecutions,
              },
              abortSignal: attemptSignal,
              modelCallId: journalState.call?.id,
              onProviderRequest: markJournalCallSent,
              streamControls:
                input.forceSendTaskHandoff || input.forceCompletionMode
                  ? {
                      toolChoice: 'required',
                      activeTools: ['send_task'],
                    }
                  : undefined,
              onContextReady: persistPreparedContext,
            });
          }

          completedGeneration = await this.streamCollector.collect(
            withStreamIdleTimeout(resultStream as AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown>, {
              backend: entryName,
              timeoutMs: userSettings.defaultTimeout,
              onTimeout: () => attemptController.abort(),
              isPaused: () =>
                this.acpUserPromptCoordinator.hasPending(generationRunId) ||
                this.streamIdlePauseTracker.isPaused(generationRunId) ||
                (this.subagentDialogueCoordinator?.hasPending(generationRunId) ?? false),
            }),
            async (chunk) => {
              observedMetrics.capture(chunk);
              if (chunk.type !== 'cognitive-operation') observedStreamParts.push(chunk as StoredStreamPart);
              await journalState.buffer?.append(chunk);
              if (chunk.type !== 'text-delta') partialStreamParts.push(chunk as StoredStreamPart);
              this.messageStream.publishTaskChunk(input.taskId, streamStepId, chunk);
              input.onChunk?.(chunk);
            },
            (text) => {
              partialText += text;
            },
          );
          break;
        } catch (error) {
          lastError = error;
          await journalState.buffer?.flush();
          if (journalState.call) await this.executionJournal?.closeModelCall(journalState.call.id, 'failed', { error, backendAttempt: index + 1 });
          if (error instanceof StreamIdleTimeoutError && taskTrace) {
            await this.executionTraces?.appendExecutionEvent(taskTrace.id, {
              type: 'model.stream.idle_timeout',
              source: 'model',
              modelCallId: journalState.call?.id ?? null,
              idempotencyKey: `task-model-idle-timeout:${userTaskMessage.id}:${index + 1}`,
              payload: {
                backend: error.backend,
                timeoutMs: error.timeoutMs,
                phase: error.phase,
                lastEventAt: error.lastEventAt?.toISOString() ?? null,
              },
            });
          }
          const canRetry =
            !input.abortSignal?.aborted &&
            !this.isAbortError(error) &&
            nextEntry !== undefined &&
            this.isRetryableError(error, entry.type) &&
            canFallbackCognitiveLoop(agent.cognitivePolicy, error, hasPublishedCognitiveOutput(partialText, partialStreamParts));
          if (canRetry) {
            if (agent.cognitivePolicy && nextEntry) {
              await this.cognitiveTelemetry?.recordCognitiveOperation({
                traceId: taskTrace?.id,
                modelCallId: journalState.call?.id,
                operation: 'loop',
                engine: { kind: entry.type, id: entry.entity.id },
                destination: { kind: nextEntry.type, id: nextEntry.entity.id },
                source: 'explicit',
                outcome: 'fallback',
                reason: cognitiveFallbackTrigger(error),
              });
            }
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
              to:
                nextEntry?.type === 'acp'
                  ? nextEntry.entity.name
                  : nextEntry?.entity.provider?.name
                    ? `${nextEntry.entity.provider.name} / ${nextEntry.entity.name}`
                    : (nextEntry?.entity.name ?? 'fallback'),
              providerType: nextEntry?.type ?? 'model',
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
                idempotencyKey: `task-continuation-handoff:${userTaskMessage.id}:${index + 1}`,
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
                idempotencyKey: `task-model-fallback:${userTaskMessage.id}:${index + 1}`,
                payload: fallbackEvent,
              });
            }
            this.logger.warn(
              `[task-step:unified-fallback] agent="${agent.name}" failedBackend="${entry.type === 'acp' ? entry.entity.name : entry.entity.name}" (${entry.type}) reason="${this.errorMessage(error)}"`,
            );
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
          cognitiveParts.length ? observedStreamParts : [...continuationState.partialStreamParts, ...completedGeneration.streamParts],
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

      const streamError = generation.streamParts.find((part) => part.type === 'error') as { error?: unknown } | undefined;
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

      // Use the model that actually ran for cost calculation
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

      const assistantMessage = await this.messagesRepository.createAssistantTaskMessage(
        input.taskId as UUID,
        persistedStepId,
        generation,
        activeAccountId as UUID | null,
      );
      if (journalState.call && taskTrace) {
        await this.executionJournal?.correlateMessage(journalState.call.id, assistantMessage.id);
        await this.executionJournal?.closeModelCall(journalState.call.id, 'completed', { finishReason: generation.finishReason, usage: generation.usage });
        const persistedCall = await this.executionJournal?.getModelCall(journalState.call.id);
        await this.messagesRepository.updateMessage(assistantMessage.id, {
          executionId: taskTrace.id,
          modelCallId: journalState.call.id,
          generationStartedAt: persistedCall?.sentAt ?? journalState.call.preparedAt,
        });
      }
      assistantPersisted = true;

      this.logger.info(
        `Generated task message stream: ${JSON.stringify({ taskId: input.taskId, textLength: generation.text.length, streamParts: generation.streamParts.length })}`,
      );

      const sendTasks = generation.streamParts
        .filter(
          (part): part is SendTaskStreamPart => this.isSendTaskStreamPart(part) && hasSuccessfulCorrelatedToolResult(generation.streamParts, part, 'send_task'),
        )
        .map((part) => ({
          instruction: typeof part.input.instruction === 'string' ? part.input.instruction : '',
          targetStepId: typeof part.input.targetStepId === 'string' ? part.input.targetStepId : null,
          label: isAgencyOutcomeLabel(part.input.label) ? part.input.label : null,
        }));

      return { messageId: assistantMessage.id, output: generation.text, usage: generation.usage, sendTasks };
    } catch (error) {
      if (journalState.call) await this.executionJournal?.closeModelCall(journalState.call.id, 'failed', { error }).catch(() => undefined);
      await this.recordTraceFailure(input.taskId, persistedStepId, error);
      const unsupported = error instanceof System1OnlyUnsupportedError || error instanceof CognitiveOperationUnsupportedError;
      if (
        !assistantPersisted &&
        (unsupported ||
          cognitiveParts.length > 0 ||
          partialText.trim().length > 0 ||
          partialStreamParts.length > 0 ||
          continuationState.partialStreamParts.length > 0)
      ) {
        const mergedText = `${continuationState.partialText}${partialText}` || (unsupported ? this.errorMessage(error) : '');
        const mergedParts = mergePersistableStreamParts([
          ...(cognitiveParts.length ? observedStreamParts : [...continuationState.partialStreamParts, ...partialStreamParts]),
          ...(unsupported ? [{ type: 'error' as const, error: this.errorMessage(error) }] : []),
        ]);
        const failedMessage = await this.messagesRepository.createAssistantTaskMessage(
          input.taskId as UUID,
          persistedStepId,
          {
            text: mergedText,
            streamParts: mergedParts,
          },
          activeAccountId as UUID | null,
        );
        await this.messagesRepository.updateMessage(failedMessage.id, {
          lifecycleStatus: 'failed',
          failedAt: new Date(),
          completedAt: null,
          executionId: taskTrace?.id ?? null,
          modelCallId: journalState.call?.id ?? null,
        });
      }
      this.logger.error(`Failed to generate task message stream: ${JSON.stringify({ taskId: input.taskId, error: this.errorMessage(error) })}`);
      throw error;
    } finally {
      this.streamIdlePauseTracker.clear(generationRunId);
      if (resultStream?.return) {
        await resultStream.return(undefined as never);
      }
    }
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
    stepName?: string;
    stepDescription?: string | null;
    agencyWorkflow?: AgencyWorkflowPromptContext | null;
    allowedNextStepIds?: string[];
    finalStepId?: string | null;
    failStepId?: string | null;
    completionMode: import('@/server/lilka/tasks/domain/types/task.types').AgencyCompletionMode;
    parallelBranch: boolean;
    protocolNudge?: boolean;
  }): string {
    const roleInstructions = input.stepDescription?.trim();
    const normalizedBasePrompt = input.baseSystemPrompt?.replace(/\s+/g, ' ').trim().toLocaleLowerCase() ?? '';
    const normalizedRoleInstructions = roleInstructions?.replace(/\s+/g, ' ').trim().toLocaleLowerCase() ?? '';
    const includeRoleInstructions = Boolean(roleInstructions) && !normalizedBasePrompt.includes(normalizedRoleInstructions);

    const workflowFanOut = input.completionMode === 'handoff' && (input.allowedNextStepIds?.length ?? 0) > 1;
    const exposeNextSteps = (input.completionMode === 'handoff' || input.completionMode === 'task_terminal') && !input.parallelBranch && !workflowFanOut;
    const nextStepLabels = (exposeNextSteps ? (input.allowedNextStepIds ?? []) : []).map((id) => {
      const member = input.agencyWorkflow?.members.find((candidate) => candidate.stepId === id);
      const stepName =
        member?.stepName ?? (id === input.finalStepId ? AGENCY_FINAL_STEP_NAME : id === input.failStepId ? AGENCY_FAIL_STEP_NAME : 'Unknown step');
      const suffix = input.completionMode === 'task_terminal' && (id === input.finalStepId || id === input.failStepId) ? ' (terminal — requires label)' : '';
      return `- ${id}: ${stepName}${suffix}`;
    });

    const operational = buildAgencyOrchestrationOperationalBlock({
      completionMode: input.completionMode,
      finalStepId: input.finalStepId,
      failStepId: input.failStepId,
      nextStepLabels,
      protocolNudge: input.protocolNudge,
    });

    if (!input.agencyWorkflow) {
      const roleLine = roleInstructions ? `Role: ${input.stepName ?? 'Agent'}${includeRoleInstructions ? `\nInstructions: ${roleInstructions}` : ''}` : '';
      return [roleLine, operational].filter(Boolean).join('\n\n');
    }

    return [
      'Agency task',
      `Goal: ${input.agencyWorkflow.description}`,
      `Role: ${input.stepName ?? 'Agent'}`,
      ...(includeRoleInstructions && roleInstructions ? [`Instructions: ${roleInstructions}`] : []),
      operational,
    ].join('\n');
  }

  private async resolveStepContext(input: {
    stepId?: string | null;
    agentId?: string | null;
    agencyId?: string | null;
    stepName?: string;
    stepDescription?: string | null;
  }): Promise<StepContextWithWorkflow> {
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
