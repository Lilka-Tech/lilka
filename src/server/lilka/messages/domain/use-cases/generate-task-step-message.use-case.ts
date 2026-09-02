import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { ExecutionModelCallEntity } from '@/server/lilka/execution-traces/domain/entities/execution-model-call.entity';
import { ExecutionJournalService } from '@/server/lilka/execution-traces/domain/services/execution-journal.service';
import { ExecutionTraceService } from '@/server/lilka/execution-traces/domain/services/execution-trace.service';
import { JournalPartBuffer } from '@/server/lilka/execution-traces/domain/services/journal-part-buffer';
import { resolvePrivateMemoryPrincipal } from '@/server/lilka/memories/domain/services/private-memory-principal';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { UpdateStepUseCase } from '@/server/lilka/steps/domain/use-cases/update-step.use-case';
import { TaskCommentService } from '@/server/lilka/task-comments/domain/services/task-comment.service';
import { isAgencyOutcomeLabel } from '@/server/shared/constants/agency-final-step.constants';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { LanguageModelUsageHelper } from '@/server/shared/helpers/language-model-usage.helper';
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
import { KnowledgeContextContract } from '../contracts/knowledge-context.contract';
import { MemoryContextContract } from '../contracts/memory-context.contract';
import { StepContextContract } from '../contracts/step-context.contract';
import { UserSettingsContract } from '../contracts/user-settings.contract';
import { MessagesRepository } from '../repositories/messages.repository';
import { AgentCapabilityResolverService } from '../services/agent-capability-resolver.service';
import { AssistantStreamCollectorService } from '../services/assistant-stream-collector.service';
import { resolveEffectiveContextWindow } from '../services/context-window-policy';
import { LocalAttachmentResolverService } from '../services/local-attachment-resolver.service';
import { MessageStreamService } from '../services/message-stream.service';
import { PromptDirectiveResolverService } from '../services/prompt-directive-resolver.service';
import { StreamIdleTimeoutError, withStreamIdleTimeout } from '../services/stream-idle-timeout';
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

type CompleteSubagencyStreamPart = StoredStreamPart & {
  type: 'tool-call';
  toolName: 'complete_subagency';
  input: {
    output?: unknown;
    targetStepId?: unknown;
  };
};

type FinishTaskStreamPart = StoredStreamPart & {
  type: 'tool-call';
  toolCallId?: string;
  toolName: 'finish_task_with_status';
  input: {
    status?: unknown;
    summary?: unknown;
    validation?: unknown;
    revisionId?: unknown;
    failureCode?: unknown;
    failureMessage?: unknown;
    evidence?: unknown;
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
    @InjectPinoLogger(GenerateTaskStepMessageUseCase.name)
    private readonly logger: PinoLogger,
    @Optional() private readonly executionTraces?: ExecutionTraceService,
    @Optional() private readonly executionJournal?: ExecutionJournalService,
    @Optional() private readonly taskComments?: TaskCommentService,
    @Optional() private readonly knowledgeContext?: KnowledgeContextContract,
  ) {}

  async execute(input: {
    taskId: string;
    collaborationProtocolVersion?: number | null;
    attemptId?: string | null;
    stepVisitId?: string | null;
    projectId?: string | null;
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
    forceTerminalFinish?: boolean;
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
    commitTerminalOutcome?: (input: {
      status: 'completed' | 'failed' | 'cancelled';
      summary: string;
      validation?: string | null;
      revisionId?: string | null;
      failureCode?: string | null;
      failureMessage?: string | null;
      evidence?: Array<{ kind: string; ref: string; label?: string }>;
    }) => Promise<{ terminalOutcomeId: string; duplicate: boolean; outcome: unknown }>;
  }): Promise<{
    messageId: string;
    output: string;
    usage?: AssistantGenerationResult['usage'];
    sendTasks?: Array<{
      instruction: string;
      targetStepId?: string | null;
      label?: import('@/server/shared/constants/agency-final-step.constants').AgencyOutcomeLabel | null;
    }>;
    subagencyExit?: { output: string; targetStepId?: string | null } | null;
    terminalOutcome?: {
      status: 'completed' | 'failed' | 'cancelled';
      summary: string;
      validation?: string | null;
      revisionId?: string | null;
      failureCode?: string | null;
      failureMessage?: string | null;
      evidence?: Array<{ kind: string; ref: string; label?: string }>;
    } | null;
  }> {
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

    const step = await this.resolveStepContext(input);
    const streamStepId = step.id;
    const persistedStepId = input.stepId ? (input.stepId as UUID) : null;
    const agent = await this.agentService.queryAgentById(step.agentId);
    this.logger.info(
      `Loaded agent for task step message: ${JSON.stringify({ taskId: input.taskId, stepId: step.id, agentId: step.agentId, model: agent.model?.name })}`,
    );

    const resolvedPrompt = await this.promptDirectiveResolver.resolve(input.input, input.projectId as UUID | null | undefined);

    const collaborationComments = await this.resolveCollaborationComments(input.taskId);
    const taskPrompt = this.formatTaskPrompt({
      userPrompt: resolvedPrompt.prompt,
      originalTaskInput: input.originalTaskInput,
      inputSource: input.inputSource,
      collaborationComments,
    });

    const model = agent.model;
    const attachmentParts = await this.localAttachmentResolver.resolve(input.attachments ?? [], model);

    const userSettings = await this.userSettingsService.getOrCreateDefault();
    const legacyAttemptController = new AbortController();
    const legacyAttemptSignal = input.abortSignal ? AbortSignal.any([input.abortSignal, legacyAttemptController.signal]) : legacyAttemptController.signal;

    const parsedPrompt = [
      ...(input.content ? this.parseContentParts(input.content, taskPrompt) : this.userPromptParser.parse(taskPrompt)),
      ...resolvedPrompt.parts,
      ...attachmentParts,
    ];

    const activeAccountId = userSettings.activeAccountId ?? null;
    const privateMemoryPrincipal = resolvePrivateMemoryPrincipal(userSettings);
    const userTaskMessage = await this.messagesRepository.createUserTaskMessage(
      input.taskId as UUID,
      persistedStepId,
      parsedPrompt,
      activeAccountId as UUID | null,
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
    const agencyContext = this.formatAgencySystemContext({
      baseSystemPrompt: agent.systemPrompt,
      stepName: step.name,
      stepDescription: step.description,
      agencyWorkflow: step.agencyWorkflow,
      allowedNextStepIds: step.allowedNextStepIds,
      finalStepId: step.finalStepId,
      failStepId: step.failStepId,
      completionMode,
      parallelBranch: Boolean(step.parallelParentId),
    });

    // Memory context is built for every agent, ACP included — ACP is an execution backend, not a
    // memory boundary.
    const [memoryContext, linkedKnowledgeContext] = await Promise.all([
      this.memoryContext.buildContext({
        userProfileId: privateMemoryPrincipal,
        projectId: (input.projectId ?? null) as UUID | null,
        conversationId: null,
        query: input.input,
      }),
      this.knowledgeContext?.buildContext({
        agentId: step.agentId as UUID,
        projectId: (input.projectId ?? null) as UUID | null,
        query: input.input,
      }) ?? Promise.resolve(''),
    ]);
    const taskTrace = await this.executionTraces?.ensureTaskTrace(input.taskId);
    const startJournalAttempt = async (backendAttempt: number, providerKind: string, modelId?: string | null) => {
      if (!taskTrace || !this.executionJournal) return null;
      const call = await this.executionJournal.startModelCall({
        executionId: taskTrace.id,
        idempotencyKey: `task:${input.taskId}:step:${persistedStepId ?? step.id}:message:${userTaskMessage.id}:backend:${backendAttempt}`,
        stepId: persistedStepId ?? step.id ?? null,
        attemptId: input.attemptId ?? null,
        stepVisitId: input.stepVisitId ?? null,
        phase:
          input.forceSendTaskHandoff || input.forceTerminalFinish || input.forceCompletionMode ? 'protocol_nudge' : backendAttempt === 1 ? 'initial' : 'retry',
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
      const executionSequence = agent.resolvedExecutionSequence ?? [];
      const isAcpAgent =
        executionSequence.length > 0
          ? executionSequence[0].type === 'acp'
          : agent.type === AgentType.ACP || agent.type === AgentType.SYSTEM || Boolean(agent.acpCommand) || Boolean(agent.acpProvider);

      // Track the model entity that actually ran for cost calculation
      let usedModelEntity: ModelEntity | null | undefined;

      if (executionSequence.length > 0) {
        // --- Unified execution sequence loop (same pattern as conversation-stream) ---
        const { skills } = await this.capabilityResolver.resolve(step.agentId as UUID);
        let lastError: unknown;

        for (const [index, entry] of executionSequence.entries()) {
          partialText = '';
          partialStreamParts.length = 0;
          const nextEntry = index < executionSequence.length - 1 ? executionSequence[index + 1] : undefined;
          const entryName =
            entry.type === 'acp' ? entry.entity.name : entry.entity.provider?.name ? `${entry.entity.provider.name} / ${entry.entity.name}` : entry.entity.name;
          const attemptController = new AbortController();
          const attemptSignal = input.abortSignal ? AbortSignal.any([input.abortSignal, attemptController.signal]) : attemptController.signal;
          let attemptUsedTool = false;

          try {
            await startJournalAttempt(index + 1, entry.type, entry.type === 'model' ? entry.entity.id : entry.entity.name);
            if (entry.type === 'acp') {
              await markJournalCallSent();
              resultStream = this.acpStream.generateStream({
                agent: { ...agent, systemPrompt },
                history: [],
                userPrompt: taskPrompt,
                workspaceCwd: input.context?.currentPath,
                projectId: input.projectId ?? undefined,
                abortSignal: attemptSignal,
                skills,
                permittedMcps: this.resolvePermittedMcps(agent),
                agencyContext,
                memoryContext,
                knowledgeContext: linkedKnowledgeContext,
                contextWindowCapTokens: userSettings.contextWindowCapTokens,
                taskId: input.taskId,
                stepId: persistedStepId,
                orchestration: {
                  collaborationProtocolVersion: input.collaborationProtocolVersion ?? 1,
                  canExitSubagency: completionMode === 'subagency_terminal',
                  completionMode,
                  stepVisitId: input.stepVisitId,
                  terminalStep: completionMode === 'task_terminal',
                  postTaskComment: async (commentInput) => {
                    if (!this.taskComments) throw new Error('TASK_COMMENTS_UNAVAILABLE');
                    const comment = await this.taskComments.append({
                      taskId: input.taskId,
                      stepId: persistedStepId,
                      stepVisitId: input.stepVisitId,
                      type: commentInput.type,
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
                        type: comment.type,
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
                  commitTerminalOutcome: async (outcome) => {
                    if (!input.commitTerminalOutcome) throw new Error('TASK_TERMINAL_COMMIT_UNAVAILABLE');
                    return input.commitTerminalOutcome(outcome);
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
              resultStream = this.aiContract.generateStream({
                agent: { ...agent, systemPrompt, fallbackModels: [] },
                userSettings,
                parsedPrompt,
                history: [],
                model: entry.entity,
                context: input.context,
                agencyContext,
                memoryContext,
                knowledgeContext: linkedKnowledgeContext,
                taskId: input.taskId,
                taskContext: {
                  taskId: input.taskId,
                  stepId: step.id ?? null,
                  agencyId: step.agencyId ?? null,
                  canExitSubagency: completionMode === 'subagency_terminal',
                  completionMode,
                  stepVisitId: input.stepVisitId,
                  finalStepId: step.finalStepId ?? null,
                  failStepId: step.failStepId ?? null,
                  terminalStep: completionMode === 'task_terminal',
                  resolveStepExecutions: input.resolveStepExecutions,
                  commitTerminalOutcome: input.commitTerminalOutcome,
                },
                abortSignal: attemptSignal,
                modelCallId: journalState.call?.id,
                onProviderRequest: markJournalCallSent,
                streamControls:
                  input.forceSendTaskHandoff || input.forceTerminalFinish || input.forceCompletionMode
                    ? {
                        toolChoice: 'required',
                        activeTools: [
                          completionMode === 'task_terminal'
                            ? 'finish_task_with_status'
                            : completionMode === 'subagency_terminal'
                              ? 'complete_subagency'
                              : 'send_task',
                        ],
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
              }),
              async (chunk) => {
                await journalState.buffer?.append(chunk);
                if (chunk.type === 'tool-call' || chunk.type === 'tool-result' || chunk.type === 'tool-error') attemptUsedTool = true;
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
              !attemptUsedTool &&
              !input.abortSignal?.aborted &&
              !this.isAbortError(error) &&
              nextEntry !== undefined &&
              this.isRetryableError(error, entry.type);
            if (canRetry) {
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
              };
              this.messageStream.publishTaskChunk(input.taskId, streamStepId, fallbackEvent);
              input.onChunk?.(fallbackEvent);
              if (taskTrace) {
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
            if (attemptUsedTool && nextEntry && this.isRetryableError(error, entry.type)) {
              throw new Error(`Fallback bloqueado porque uma ferramenta já foi executada: ${this.errorMessage(error)}`);
            }
            throw error;
          }
        }

        if (!completedGeneration) {
          throw lastError instanceof Error ? lastError : new Error(`All execution backends failed for agent ${agent.id}`);
        }
      } else if (isAcpAgent) {
        // Legacy ACP path (executionSequence is empty)
        const { skills } = await this.capabilityResolver.resolve(step.agentId as UUID);
        const acpProviders = this.resolveAcpProviderSequence(agent);
        if (acpProviders.length === 0) {
          throw new Error(`Agent ${agent.id} has no ACP provider configured`);
        }

        let lastAcpError: unknown;
        for (const [acpIndex, acpProvider] of acpProviders.entries()) {
          try {
            await startJournalAttempt(acpIndex + 1, 'acp', acpProvider.name);
            await markJournalCallSent();
            resultStream = this.acpStream.generateStream({
              agent: { ...agent, systemPrompt },
              history: [],
              userPrompt: taskPrompt,
              workspaceCwd: input.context?.currentPath,
              projectId: input.projectId ?? undefined,
              abortSignal: legacyAttemptSignal,
              skills,
              permittedMcps: this.resolvePermittedMcps(agent),
              agencyContext,
              memoryContext,
              knowledgeContext: linkedKnowledgeContext,
              contextWindowCapTokens: userSettings.contextWindowCapTokens,
              taskId: input.taskId,
              stepId: persistedStepId,
              orchestration: {
                collaborationProtocolVersion: input.collaborationProtocolVersion ?? 1,
                canExitSubagency: completionMode === 'subagency_terminal',
                terminalStep: completionMode === 'task_terminal',
                postTaskComment: async (commentInput) => {
                  if (!this.taskComments) throw new Error('TASK_COMMENTS_UNAVAILABLE');
                  const comment = await this.taskComments.append({
                    taskId: input.taskId,
                    stepId: persistedStepId,
                    stepVisitId: input.stepVisitId,
                    type: commentInput.type,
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
                      type: comment.type,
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
                commitTerminalOutcome: async (outcome) => {
                  if (!input.commitTerminalOutcome) throw new Error('TASK_TERMINAL_COMMIT_UNAVAILABLE');
                  return input.commitTerminalOutcome(outcome);
                },
              },
              acpCommand: acpProvider.command,
              acpArgs: acpProvider.args?.length ? JSON.stringify(acpProvider.args) : null,
              acpEnv: acpProvider.envData ? JSON.stringify(acpProvider.envData) : null,
              onContextReady: persistPreparedContext,
            });
            break;
          } catch (error) {
            lastAcpError = error;
            if (journalState.call) await this.executionJournal?.closeModelCall(journalState.call.id, 'failed', { error, backendAttempt: acpIndex + 1 });
            if (acpIndex < acpProviders.length - 1 && this.isAcpRetryableError(error)) {
              this.logger.warn(
                `[task-step:acp-fallback] agent="${agent.name}" failedProvider="${acpProvider.name}" nextProvider="${acpProviders[acpIndex + 1]?.name ?? 'none'}" reason="${this.errorMessage(error)}"`,
              );
              continue;
            }
            throw error;
          }
        }

        if (!resultStream) {
          throw lastAcpError instanceof Error ? lastAcpError : new Error('All ACP providers failed');
        }
      } else {
        // Legacy model path (executionSequence is empty)
        const effectiveModel = model;
        if (!effectiveModel) throw new Error(`Agent ${agent.id} has no model configured`);
        await startJournalAttempt(1, 'model', effectiveModel.id);
        usedModelEntity = effectiveModel;
        resultStream = this.aiContract.generateStream({
          agent: { ...agent, systemPrompt },
          userSettings,
          parsedPrompt,
          history: [],
          model: effectiveModel,
          context: input.context,
          agencyContext,
          memoryContext,
          knowledgeContext: linkedKnowledgeContext,
          taskId: input.taskId,
          taskContext: {
            taskId: input.taskId,
            stepId: step.id ?? null,
            agencyId: step.agencyId ?? null,
            canExitSubagency: completionMode === 'subagency_terminal',
            completionMode,
            stepVisitId: input.stepVisitId,
            finalStepId: step.finalStepId ?? null,
            failStepId: step.failStepId ?? null,
            terminalStep: completionMode === 'task_terminal',
            resolveStepExecutions: input.resolveStepExecutions,
            commitTerminalOutcome: input.commitTerminalOutcome,
          },
          abortSignal: legacyAttemptSignal,
          modelCallId: journalState.call?.id,
          onProviderRequest: markJournalCallSent,
          streamControls:
            input.forceSendTaskHandoff || input.forceTerminalFinish || input.forceCompletionMode
              ? {
                  toolChoice: 'required',
                  activeTools: [
                    completionMode === 'task_terminal'
                      ? 'finish_task_with_status'
                      : completionMode === 'subagency_terminal'
                        ? 'complete_subagency'
                        : 'send_task',
                  ],
                }
              : undefined,
          onContextReady: persistPreparedContext,
        });
      }

      const generation =
        completedGeneration ??
        (await this.streamCollector.collect(
          withStreamIdleTimeout(resultStream as AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown>, {
            backend: model?.provider?.name ? `${model.provider.name} / ${model.name}` : (model?.name ?? agent.name),
            timeoutMs: userSettings.defaultTimeout,
            onTimeout: () => legacyAttemptController.abort(),
          }),
          async (chunk) => {
            await journalState.buffer?.append(chunk);
            if (chunk.type !== 'text-delta') partialStreamParts.push(chunk as StoredStreamPart);
            this.messageStream.publishTaskChunk(input.taskId, streamStepId, chunk);
            input.onChunk?.(chunk);
          },
          (text) => {
            partialText += text;
          },
        ));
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

      const exitPart = generation.streamParts.find(
        (part): part is CompleteSubagencyStreamPart =>
          this.isCompleteSubagencyStreamPart(part) && hasSuccessfulCorrelatedToolResult(generation.streamParts, part, 'complete_subagency'),
      );
      const subagencyExit = exitPart
        ? {
            output: typeof exitPart.input.output === 'string' ? exitPart.input.output : generation.text,
            targetStepId: typeof exitPart.input.targetStepId === 'string' ? exitPart.input.targetStepId : null,
          }
        : null;

      const finishPart = generation.streamParts.find(
        (part): part is FinishTaskStreamPart =>
          this.isFinishTaskStreamPart(part) && hasSuccessfulCorrelatedToolResult(generation.streamParts, part, 'finish_task_with_status'),
      );
      const terminalOutcome =
        finishPart && this.isTerminalStatus(finishPart.input.status)
          ? {
              status: finishPart.input.status,
              summary: typeof finishPart.input.summary === 'string' ? finishPart.input.summary : generation.text,
              validation: typeof finishPart.input.validation === 'string' ? finishPart.input.validation : null,
              revisionId: typeof finishPart.input.revisionId === 'string' ? finishPart.input.revisionId : null,
              failureCode: typeof finishPart.input.failureCode === 'string' ? finishPart.input.failureCode : null,
              failureMessage: typeof finishPart.input.failureMessage === 'string' ? finishPart.input.failureMessage : null,
              evidence: this.parseEvidence(finishPart.input.evidence),
            }
          : null;

      return { messageId: assistantMessage.id, output: generation.text, usage: generation.usage, sendTasks, subagencyExit, terminalOutcome };
    } catch (error) {
      if (journalState.call) await this.executionJournal?.closeModelCall(journalState.call.id, 'failed', { error }).catch(() => undefined);
      await this.recordTraceFailure(input.taskId, persistedStepId, error);
      if (!assistantPersisted && partialText.trim().length > 0) {
        const failedMessage = await this.messagesRepository.createAssistantTaskMessage(
          input.taskId as UUID,
          persistedStepId,
          {
            text: partialText,
            streamParts: partialStreamParts,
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

  private formatTaskPrompt(input: {
    userPrompt: string;
    originalTaskInput?: string;
    inputSource?: 'user-input' | 'previous-step-output';
    collaborationComments?: Array<{ type: string; body: string; authorName?: string | null; createdAt: Date }>;
  }): string {
    const sections: string[][] = [];

    // Original task input is always visible — like the card description in a project board
    if (input.originalTaskInput && input.inputSource !== 'user-input') {
      sections.push(['Original Task (your mission — do not modify)', input.originalTaskInput]);
    }

    if (input.collaborationComments?.length) {
      sections.push([
        'Relevant collaboration notes',
        input.collaborationComments.map((comment) => `- [${comment.type}]${comment.authorName ? ` ${comment.authorName}:` : ''} ${comment.body}`).join('\n'),
      ]);
    }

    sections.push(['Input source', input.inputSource ?? 'previous-step-output'], ['Input', input.userPrompt]);

    return sections.map(([title, content]) => `${title}:\n${content}`).join('\n\n');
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
  }): string {
    const roleInstructions = input.stepDescription?.trim();
    const normalizedBasePrompt = input.baseSystemPrompt?.replace(/\s+/g, ' ').trim().toLocaleLowerCase() ?? '';
    const normalizedRoleInstructions = roleInstructions?.replace(/\s+/g, ' ').trim().toLocaleLowerCase() ?? '';
    const includeRoleInstructions = Boolean(roleInstructions) && !normalizedBasePrompt.includes(normalizedRoleInstructions);

    if (!input.agencyWorkflow)
      return roleInstructions ? `Role: ${input.stepName ?? 'Agent'}${includeRoleInstructions ? `\nInstructions: ${roleInstructions}` : ''}` : '';

    const workflowFanOut = input.completionMode === 'handoff' && (input.allowedNextStepIds?.length ?? 0) > 1;
    const exposeNextSteps = input.completionMode === 'handoff' && !input.parallelBranch && !workflowFanOut;
    const nextSteps = (exposeNextSteps ? (input.allowedNextStepIds ?? []) : []).map((id) => {
      const member = input.agencyWorkflow?.members.find((candidate) => candidate.stepId === id);
      return `- ${id}: ${member?.stepName ?? 'Unknown step'}`;
    });
    const workflowInstruction =
      input.completionMode === 'task_terminal'
        ? 'Finish this task with finish_task_with_status. Do not call send_task or complete_subagency.'
        : input.completionMode === 'subagency_terminal'
          ? 'Complete this sub-agency with complete_subagency. Return only the final output to the parent; do not choose a parent step and do not call finish_task_with_status or send_task.'
          : input.completionMode === 'parallel_branch' || input.parallelBranch
            ? 'Complete only this role. The parallel parent combines results automatically; do not call send_task.'
            : workflowFanOut
              ? 'Complete this role. The workflow fans out automatically; do not call send_task.'
              : 'After completing this role, call send_task for the configured next step. Do not call finish_task_with_status.';

    return [
      'Agency task',
      `Goal: ${input.agencyWorkflow.description}`,
      `Role: ${input.stepName ?? 'Agent'}`,
      ...(includeRoleInstructions && roleInstructions ? [`Instructions: ${roleInstructions}`] : []),
      `Completion: ${workflowInstruction}`,
      'Record durable results with post_task_comment when relevant.',
      ...(nextSteps.length > 0 ? [`Next step:\n${nextSteps.join('\n')}`] : []),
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

  private resolveAcpProviderSequence(agent: AgentEntity): Array<{ name: string; command: string; args?: string[]; envData?: Record<string, string> }> {
    const providers: Array<{ name: string; command: string; args?: string[]; envData?: Record<string, string> }> = [];

    if (agent.acpProvider) {
      providers.push(agent.acpProvider);
    } else if (agent.acpCommand) {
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
    if (error instanceof StreamIdleTimeoutError) return true;
    if (this.isAbortError(error)) return false;
    // Respect the configured backend order for every failure. Cancellation is
    // terminal, and retries after tool side effects are blocked by the caller.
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

  private isCompleteSubagencyStreamPart(part: StoredStreamPart): part is CompleteSubagencyStreamPart {
    if (part.type !== 'tool-call' || part.toolName !== 'complete_subagency') return false;
    return Boolean(part.input && typeof part.input === 'object');
  }

  private async resolveCollaborationComments(taskId: string) {
    try {
      if (!this.taskComments) return [];
      return await this.taskComments.collaborationContext({ taskId, limit: 12 });
    } catch (error) {
      this.logger.warn(`Failed to load collaboration comments for task ${taskId}: ${this.errorMessage(error)}`);
      return [];
    }
  }

  private isFinishTaskStreamPart(part: StoredStreamPart): part is FinishTaskStreamPart {
    return part.type === 'tool-call' && part.toolName === 'finish_task_with_status' && Boolean(part.input && typeof part.input === 'object');
  }

  private isTerminalStatus(value: unknown): value is 'completed' | 'failed' | 'cancelled' {
    return value === 'completed' || value === 'failed' || value === 'cancelled';
  }

  private parseEvidence(value: unknown): Array<{ kind: string; ref: string; label?: string }> {
    if (!Array.isArray(value)) return [];
    return value.flatMap((item) => {
      if (!item || typeof item !== 'object') return [];
      const record = item as Record<string, unknown>;
      if (typeof record.kind !== 'string' || typeof record.ref !== 'string') return [];
      return [{ kind: record.kind, ref: record.ref, ...(typeof record.label === 'string' ? { label: record.label } : {}) }];
    });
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
