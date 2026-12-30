import { randomUUID } from 'node:crypto';
import { Injectable, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import type { FinishReason, LanguageModelUsage, ProviderMetadata, TextStreamPart, ToolSet } from 'ai';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { MemoryContextBundle } from '@/server/lilka/memories/domain/services/memory-context.types';
import { resolvePrivateMemoryPrincipal } from '@/server/lilka/memories/domain/services/private-memory-principal';
import { BoundedEventChannel as AsyncEventChannel } from '@/server/lilka/messages/domain/services/bounded-event-channel';
import {
  childDeniedEngines,
  childRuntimeModel,
  childRuntimeTextStream,
  prepareChildContext,
  snapshotChildAgent,
} from '@/server/lilka/messages/domain/services/cognitive-child-stream';
import { ExecutionJournalService } from '@/server/lilka/messages/journal/application/services/execution-journal.service';
import { ExecutionTraceService } from '@/server/lilka/messages/journal/application/services/execution-trace.service';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import type { SkillWithFiles } from '@/server/lilka/skills/domain/repositories/skill.repository';
import { CONVERSATION_WORKSPACE_TOOL_NAMES } from '@/server/lilka/tools/outbound/tools/lilka/workspace-tool-names';
import type { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { isSystemOneCognitiveKind } from '@/server/shared/enums/agents/agent-cognitive-kind.enum';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import { StreamRunRetention } from '@/server/shared/helpers/http/stream-resource-budget';
import { LanguageModelUsageHelper } from '@/server/shared/helpers/language-model-usage.helper';
import { EngineOperationUnsupportedError } from '@/server/shared/modules/ai/engine-operation-error';
import type {
  AttachedSkillMetadata,
  DomainLanguageModelUsage,
  DomainProviderMetadata,
  StoredStreamPart,
  SubagentDiscoveryContext,
  SubagentGenerationResult,
  SubagentStreamEvent,
  SubagentWorkerRuntime,
} from '@/server/shared/types/message-generation.type';
import { isSubagentMessageToolName, SUBAGENT_TOOL_NAMES } from '@/server/shared/types/message-generation.type';
import { readSubagentControl, type SubagentControl, subagentVerbOf } from '@/server/shared/types/subagent-control';
import type { UUID } from '@/server/shared/types/uuid';
import { AdvisorExecutorContract } from '../../domain/contracts/advisor-executor.contract';
import { AiContract } from '../../domain/contracts/ai.contract';
import { DecisionExplorationStreamPort } from '../../domain/contracts/decision-exploration-stream.port';
import { type SubagentExecutionContext, SubagentExecutorContract } from '../../domain/contracts/subagent-executor.contract';
import { SubagentMessageDispatcherContract } from '../../domain/contracts/subagent-message-dispatcher.contract';
import { ToolSetBuilderContract } from '../../domain/contracts/tool-set-builder.contract';
import { AgentCapabilityResolverService, type ResolvedAgentCapabilities } from '../../domain/services/agent-capability-resolver.service';
import { resolveEffectiveContextWindow } from '../../domain/services/context-window-policy';
import { InlineChildJournalAttempt } from '../../domain/services/inline-child-journal';
import { JournalTranscriptRetention } from '../../domain/services/journal-transcript-retention';
import { PersistedSubagentService } from '../../domain/services/persisted-subagent.service';
import { SubagentDialogueCoordinator } from '../../domain/services/subagent-dialogue-coordinator.service';
import { drainSubagentStream, readSubagentEvent } from '../../domain/services/subagent-discovery.helper';

const CHILD_RETENTION = Symbol('inline-child-retention');
const CHILD_TRANSCRIPT = Symbol('inline-child-transcript');
type ChargedChildContext = SubagentExecutionContext & {
  [CHILD_RETENTION]?: StreamRunRetention;
  [CHILD_TRANSCRIPT]?: { owner: JournalTranscriptRetention; parts: StoredStreamPart[] };
};
type InlineSubagentExecutionContext = SubagentExecutionContext & { parentDialogueRunId?: string | null; answeringParentQuestion?: boolean };

type SubagentToolCallArgs = {
  name?: string;
  leaderName?: string;
  prompt?: string;
  systemPrompt?: string;
  objective?: string;
  suggestedTasks?: string[];
  leaderSystemPrompt?: string;
};

/**
 * A minimal single-consumer async channel used to merge events produced by
 * several concurrent tasks (the leader stream driver, background workers, and the
 * parent-answer loop) into one async-iterable stream. Producers call {@link push}
 * and exactly one consumer iterates it; {@link close} ends iteration once the
 * buffer drains.
 */

/**
 * Result of a single subagent model turn. Extends the normal generation result
 * with an optional `pausedForParent` signal: when present, the turn stopped
 * because the subagent called `ask_parent` and the turn loop must fetch the
 * parent's answer before resuming.
 */
type ProcessTurnResult = SubagentGenerationResult & {
  pausedForParent?: { questionId: string; question: string; context?: string };
};

@Injectable()
export class SubagentExecutorAdapter implements SubagentExecutorContract {
  static readonly MAX_DEPTH = 3;
  static readonly MAX_TOOL_STEPS = 100;
  /**
   * Defensive upper bound on how long a subagent waits for its parent to answer
   * an `ask_parent` question. Cancellation of the run releases the wait sooner;
   * this only prevents an indefinite hang if the parent never drains the queue.
   */
  static readonly ASK_PARENT_TIMEOUT_MS = 5 * 60 * 1000;

  constructor(
    @InjectPinoLogger(SubagentExecutorAdapter.name)
    private readonly logger: PinoLogger,
    private readonly toolSetBuilder: ToolSetBuilderContract,
    private readonly agentCapabilityResolver: AgentCapabilityResolverService,
    private readonly advisorExecutor: AdvisorExecutorContract,
    @Optional()
    private readonly dialogueCoordinator?: SubagentDialogueCoordinator,
    @Optional() private readonly moduleRef?: ModuleRef,
    @Optional() private readonly decisionExplorationStream?: DecisionExplorationStreamPort,
  ) {}

  async *executeSubagentStream(inputParams: {
    parentAgent: AgentEntity;
    model: ModelEntity;
    prompt: string;
    name?: string;
    systemPrompt: string;
    depth: number;
    role?: 'team-leader' | 'worker';
    userSettings: UserSettingsEntity;
    memoryContext?: MemoryContextBundle;
    sessionContext?: string;
    abortSignal?: AbortSignal;
    executionContext?: SubagentExecutionContext;
  }): AsyncGenerator<SubagentStreamEvent, SubagentGenerationResult, unknown> {
    let params = inputParams;
    const denied = childDeniedEngines(params.parentAgent, params.executionContext?.ancestorDeniedEngines);
    const parent = params.parentAgent;
    params = {
      ...params,
      parentAgent: snapshotChildAgent(parent, denied),
      executionContext: {
        ...params.executionContext,
        parentAgentId: parent.id,
        policySource: 'inherit_snapshot',
        ancestorDeniedEngines: denied,
        maxDepth: Math.min(SubagentExecutorAdapter.MAX_DEPTH, params.executionContext?.maxDepth ?? Number.POSITIVE_INFINITY),
      },
    };
    let { parentAgent } = params;
    const { model, prompt, systemPrompt, depth, role = 'worker', userSettings, memoryContext, sessionContext } = params;
    let subagentId: string = randomUUID();
    params.executionContext = {
      ...params.executionContext,
      childId: subagentId,
    };

    if (depth >= (params.executionContext?.maxDepth ?? SubagentExecutorAdapter.MAX_DEPTH)) {
      this.logger.warn(`Max depth reached: ${depth} for subagent ${subagentId}`);
      yield {
        type: 'subagent-error',
        subagentId,
        depth,
        error: 'Maximum subagent depth reached',
      };
      return { text: 'Error: Maximum subagent depth reached', error: 'Maximum subagent depth reached' };
    }

    let persistence: PersistedSubagentService | undefined;
    let handle: Awaited<ReturnType<PersistedSubagentService['beginInline']>> | undefined;
    if (params.executionContext?.conversationId) {
      if (!this.moduleRef) throw new Error('PERSISTED_SUBAGENT_SERVICE_UNAVAILABLE');
      persistence = this.moduleRef.get(PersistedSubagentService, { strict: false });
      if (!persistence) throw new Error('PERSISTED_SUBAGENT_SERVICE_UNAVAILABLE');
      handle = await persistence.beginInline({
        parentConversationId: params.executionContext.conversationId as UUID,
        parentAgent,
        model,
        prompt,
        systemPrompt,
        title: params.name,
        accountUserId: params.executionContext.userProfileId as UUID | undefined,
      });
      parentAgent = handle.agent;
      subagentId = handle.conversationId;
      params.executionContext = {
        ...params.executionContext,
        conversationId: handle.conversationId,
        parentDialogueRunId: params.executionContext.generationRunId,
        generationRunId: handle.generationRunId,
        userProfileId: handle.accountUserId,
        childId: handle.conversationId,
        parentAgentId: parent.id,
      } as InlineSubagentExecutionContext;
    }
    const childRetention = new StreamRunRetention();
    const childTranscript = { owner: new JournalTranscriptRetention(), parts: [] as StoredStreamPart[] };
    params.executionContext = { ...params.executionContext, [CHILD_RETENTION]: childRetention, [CHILD_TRANSCRIPT]: childTranscript } as ChargedChildContext;
    let finalized = false;
    this.logger.info(`Starting subagent ${subagentId} at depth ${depth}`);
    try {
      yield { type: 'subagent-start', subagentId, depth, role: systemPrompt };
      let generation = yield* this.runSubagentTurns({
        model,
        systemPrompt,
        prompt,
        parentAgent,
        userSettings,
        depth,
        role,
        subagentId,
        memoryContext,
        sessionContext,
        abortSignal: params.abortSignal,
        executionContext: params.executionContext,
      });

      if (generation.usage && model) {
        const cost = LanguageModelUsageHelper.calculateCost({
          billingMode: model.provider?.billingMode,
          inputTokens: generation.usage.inputTokens,
          outputTokens: generation.usage.outputTokens,
          totalTokens: generation.usage.totalTokens,
          promptTokens: generation.usage.promptTokens,
          completionTokens: generation.usage.completionTokens,
          cachedInputTokens: generation.usage.cachedInputTokens,
          pricePerMTokensIn: model.pricePerMTokensIn,
          pricePerMTokensOut: model.pricePerMTokensOut,
          pricePerMTokensCachedIn: model.pricePerMTokensCachedIn,
        });
        generation.usage.costStatus = cost.status;
        generation.usage.costUsd = cost.amountUsd ?? undefined;
        generation.usage.contextWindow = model.contextWindow ?? undefined;
        generation.usage.effectiveContextWindow = resolveEffectiveContextWindow(model.contextWindow, userSettings.contextWindowCapTokens) ?? undefined;
      }

      const cancelled = Boolean(params.abortSignal?.aborted || generation.cancelled);
      if (cancelled) generation = { ...generation, cancelled: true };
      const failure = cancelled
        ? new Error('SUBAGENT_CANCELLED')
        : generation.error
          ? new Error(generation.error)
          : generation.finishReason === 'error'
            ? new Error('SUBAGENT_GENERATION_FAILED')
            : undefined;
      if (handle && persistence) {
        finalized = true;
        generation = await persistence.finishInline(handle, generation, failure, (value) => childRetention.retain(value));
      }
      if (failure) {
        yield { type: 'subagent-error', subagentId, depth, error: failure.message };
        return { ...generation, error: failure.message };
      }
      yield { type: 'subagent-done', subagentId, depth, result: generation.text };
      return generation;
    } catch (error) {
      if (handle && persistence && !finalized) {
        finalized = true;
        const failure = error instanceof Error ? error.message : String(error);
        const result = await persistence.finishInline(
          handle,
          { text: '', error: failure, ...(params.abortSignal?.aborted ? { cancelled: true } : {}) },
          error,
          (value) => childRetention.retain(value),
        );
        yield { type: 'subagent-error', subagentId, depth, error: failure };
        return { ...result, error: failure };
      }
      throw error;
    } finally {
      try {
        if (handle && persistence && !finalized) {
          finalized = true;
          const error = new Error('SUBAGENT_CANCELLED');
          await persistence.finishInline(handle, { text: '', error: error.message, cancelled: true }, error, (value) => childRetention.retain(value));
        }
      } finally {
        childRetention.clear();
        childTranscript.owner.clear();
      }
    }
  }

  async *executeTeamStream(params: {
    parentAgent: AgentEntity;
    model: ModelEntity;
    objective: string;
    suggestedTasks: string[];
    leaderSystemPrompt: string;
    leaderName?: string;
    depth: number;
    userSettings: UserSettingsEntity;
    memoryContext?: MemoryContextBundle;
    sessionContext?: string;
    abortSignal?: AbortSignal;
    executionContext?: SubagentExecutionContext;
  }): AsyncGenerator<SubagentStreamEvent, SubagentGenerationResult, unknown> {
    const {
      parentAgent,
      model,
      objective,
      suggestedTasks,
      leaderSystemPrompt,
      depth,
      userSettings,
      memoryContext,
      sessionContext,
      abortSignal,
      executionContext,
    } = params;
    const tasksFormatted = suggestedTasks.map((t, i) => `${i + 1}. ${t}`).join('\n');
    const prompt = `## Objective\n${objective}\n\n## Suggested Tasks\n${tasksFormatted}`;

    return yield* this.executeSubagentStream({
      parentAgent,
      model,
      prompt,
      systemPrompt: leaderSystemPrompt,
      name: params.leaderName,
      depth,
      role: 'team-leader',
      userSettings,
      memoryContext,
      sessionContext,
      abortSignal,
      executionContext,
    });
  }

  private async buildToolsForDepth(
    parentAgent: AgentEntity,
    model: ModelEntity,
    userSettings: UserSettingsEntity,
    depth: number,
    role: 'team-leader' | 'worker',
    resolvedCapabilities: ResolvedAgentCapabilities,
    memoryContext?: MemoryContextBundle,
    sessionContext?: string,
    abortSignal?: AbortSignal,
    executionContext?: SubagentExecutionContext,
    workerRuntime?: SubagentWorkerRuntime,
  ): Promise<ToolSet> {
    const projectId = executionContext ? (executionContext.projectId ?? undefined) : (parentAgent.scopeProjectId ?? undefined);
    const conversationId = executionContext?.conversationId ?? undefined;
    const permissions = resolvedCapabilities.toolPermissions.filter((permission) => {
      const name = permission.tool?.name;
      if (!projectId && name && (CONVERSATION_WORKSPACE_TOOL_NAMES as readonly string[]).includes(name)) return false;
      return name !== 'rename_current_conversation' || Boolean(conversationId);
    });
    return (await this.toolSetBuilder.buildToolSet(permissions, {
      memoryPrincipal: executionContext?.userProfileId ?? resolvePrivateMemoryPrincipal(userSettings),
      activeModel: model.provider
        ? {
            id: model.id,
            name: model.name,
            provider: {
              name: model.provider.name,
              apiKey: model.provider.apiKey ?? '',
              baseUrl: model.provider.baseUrl ?? '',
              authFields: model.provider.authFields ?? [],
              configurationRequired: model.provider.configurationRequired,
            },
          }
        : null,
      agentName: parentAgent.name,
      actor: {
        kind: 'subagent',
        id: parentAgent.id,
        name: parentAgent.name,
        depth,
        ...(executionContext?.generationRunId ? { parentRunId: executionContext.generationRunId } : {}),
        role,
      },
      toolUseMode: AgentCapabilityMode.DISCOVERY,
      skillUseMode: AgentCapabilityMode.DISCOVERY,
      mcpUseMode: AgentCapabilityMode.DISCOVERY,
      workspaceCwd: executionContext?.workspaceRoot,
      toolExecutionMode: parentAgent.toolExecutionMode ?? ToolExecutionMode.SYNC,
      skillRefs: this.getSkillRefs(resolvedCapabilities.skills),
      attachedSkills: this.getAttachedSkills(resolvedCapabilities.skills),
      subagentDiscovery: this.buildSubagentDiscovery(
        parentAgent,
        model,
        userSettings,
        depth,
        memoryContext,
        sessionContext,
        abortSignal,
        executionContext,
        role === 'worker',
        workerRuntime,
      ),
      currentDepth: depth,
      maxDepth: executionContext?.maxDepth ?? SubagentExecutorAdapter.MAX_DEPTH,
      // Copilot streams reject declaration-only (intercepted) tools; do not expose them there.
      subagentToolNames: model.provider?.name === 'github-copilot-account' ? [] : [...SUBAGENT_TOOL_NAMES],
      subagentRole: role,
      projectId,
      conversationId,
      agentId: parentAgent.id,
      generationRunId: executionContext?.generationRunId ?? undefined,
      abortSignal,
    })) as ToolSet;
  }

  private buildSubagentDiscovery(
    parentAgent: AgentEntity,
    model: ModelEntity,
    userSettings: UserSettingsEntity,
    depth: number,
    memoryContext?: MemoryContextBundle,
    sessionContext?: string,
    abortSignal?: AbortSignal,
    executionContext?: SubagentExecutionContext,
    pauseParent = false,
    workerRuntime?: SubagentWorkerRuntime,
  ): SubagentDiscoveryContext {
    let parentQuestions = 0;
    let submitted = false;
    const spawnStream = (toolName: string, args: Record<string, unknown>): AsyncGenerator<SubagentStreamEvent, SubagentGenerationResult, unknown> => {
      if (toolName === 'spawn_subagent')
        return this.executeSubagentStream({
          parentAgent,
          model,
          prompt: String(args.prompt ?? ''),
          name: typeof args.name === 'string' ? args.name : undefined,
          systemPrompt: String(args.systemPrompt ?? ''),
          depth: depth + 1,
          userSettings,
          memoryContext,
          sessionContext,
          abortSignal,
          executionContext,
        });
      if (toolName === 'spawn_subagent_team')
        return this.executeTeamStream({
          parentAgent,
          model,
          objective: String(args.objective ?? ''),
          suggestedTasks: Array.isArray(args.suggestedTasks) ? args.suggestedTasks.map(String) : [],
          leaderSystemPrompt: String(args.leaderSystemPrompt ?? ''),
          leaderName: typeof args.leaderName === 'string' ? args.leaderName : undefined,
          depth: depth + 1,
          userSettings,
          memoryContext,
          sessionContext,
          abortSignal,
          executionContext,
        });
      throw new Error('SUBAGENT_DISCOVERY_TOOL_UNSUPPORTED');
    };
    return {
      depth: depth + 1,
      pauseParent,
      ...(workerRuntime ? { workerRuntime } : {}),
      streamSubagent: spawnStream,
      executeSubagent: async (toolName, args) => {
        abortSignal?.throwIfAborted();
        if (toolName === 'ask_parent') {
          if ((executionContext as InlineSubagentExecutionContext | undefined)?.answeringParentQuestion)
            throw new Error('SUBAGENT_PARENT_ANSWER_RECURSION_FORBIDDEN');
          const question = String(args.question ?? '').trim();
          const context = args.context !== undefined ? String(args.context) : undefined;
          const runId = (executionContext as InlineSubagentExecutionContext | undefined)?.parentDialogueRunId;
          const childId = executionContext?.conversationId;
          if (!question) throw new Error('ask_parent requires a non-empty question');
          if (!this.dialogueCoordinator || !runId || !childId) throw new Error('SUBAGENT_PARENT_DIALOGUE_PROVENANCE_REQUIRED');
          if (++parentQuestions > SubagentExecutorAdapter.MAX_TOOL_STEPS) throw new Error('SUBAGENT_PARENT_QUESTION_LIMIT_EXCEEDED');
          const questionId = randomUUID();
          const { promise } = this.dialogueCoordinator.enqueueQuestionWithId({
            runId: runId as UUID,
            questionId,
            subagentId: childId,
            depth,
            question,
            context,
            abortSignal: this.buildAbortSignal(SubagentExecutorAdapter.ASK_PARENT_TIMEOUT_MS, abortSignal),
          });
          const outcome = await promise;
          abortSignal?.throwIfAborted();
          if (outcome.status !== 'answered')
            throw new Error(outcome.status === 'cancelled' ? 'SUBAGENT_PARENT_QUESTION_CANCELLED' : 'SUBAGENT_PARENT_QUESTION_FAILED');
          return { text: outcome.answer, dialogue: { questionId, runId, subagentId: childId, status: 'answered' } };
        }
        if (toolName === 'submit_result') {
          const result = typeof args.result === 'string' ? args.result : '';
          if (!result.trim()) throw new Error('submit_result requires a non-empty result');
          if (submitted) throw new Error('SUBAGENT_RESULT_ALREADY_SUBMITTED');
          submitted = true;
          return { accepted: true, result };
        }
        if (isSubagentMessageToolName(toolName)) {
          const dispatcher = this.moduleRef?.get(SubagentMessageDispatcherContract, { strict: false });
          const callerConversationId = executionContext?.conversationId as UUID | undefined;
          if (!dispatcher || !callerConversationId) return { text: 'Error: persisted child messaging requires an owning conversation.' };
          const subagentId = String(args.subagentId ?? '').trim() as UUID;
          if (toolName === 'inspect_subagent_delivery')
            return dispatcher.inspectDelivery({
              callerConversationId,
              subagentId,
              receiptId: String(args.receiptId ?? ''),
              accountUserId: executionContext?.userProfileId as UUID | undefined,
            });
          return dispatcher.dispatch({
            callerConversationId,
            subagentId,
            message: String(args.message ?? ''),
            abortSignal,
            accountUserId: executionContext?.userProfileId as UUID | undefined,
          });
        }
        if (toolName === 'ask_advisor') {
          const advisorStream = this.advisorExecutor.consultAdvisorStream({
            callerAgent: parentAgent,
            advisorRef: {
              id: args.advisorId ? String(args.advisorId) : undefined,
              name: args.advisorName ? String(args.advisorName) : undefined,
            },
            question: String(args.question ?? ''),
            context: args.context !== undefined ? String(args.context) : undefined,
            depth: depth + 1,
            userSettings,
            abortSignal,
            executionContext,
          });
          let next = await advisorStream.next();
          while (!next.done) next = await advisorStream.next();
          return next.value ?? { text: '' };
        }
        return drainSubagentStream(spawnStream(toolName, args));
      },
    };
  }

  private async startStream(
    model: ModelEntity,
    systemPrompt: string,
    prompt: string,
    parentAgent: AgentEntity,
    userSettings: UserSettingsEntity,
    depth: number,
    role: 'team-leader' | 'worker',
    memoryContext?: MemoryContextBundle,
    sessionContext?: string,
    abortSignal?: AbortSignal,
    executionContext?: SubagentExecutionContext,
    /**
     * Prior conversation turns to continue from. When provided, the subagent
     * resumes an in-progress conversation (e.g. after an `ask_parent` round-trip)
     * instead of starting fresh from `prompt`. The `prompt` is always appended as
     * the initial user turn; `priorTurns` are appended after it.
     */
    priorTurns?: Array<{ role: 'assistant' | 'user'; content: string }>,
    workerRuntime?: SubagentWorkerRuntime,
  ) {
    const resolvedCapabilities = await this.agentCapabilityResolver.resolve(parentAgent.id, executionContext?.projectId as UUID | undefined);

    {
      const moduleRef = this.moduleRef;
      if (!moduleRef) throw new EngineOperationUnsupportedError('loop', 'child_runtime_unavailable');
      const runtime = moduleRef.get(AiContract, { strict: false });
      if (!runtime) throw new EngineOperationUnsupportedError('loop', 'child_runtime_unavailable');
      const child = { ...parentAgent, systemPrompt } as AgentEntity;
      const turns = [{ role: 'user' as const, content: prompt }, ...(priorTurns ?? [])];
      const latest = turns[turns.length - 1];
      const isPureSystemOne = isSystemOneCognitiveKind(child);
      const pinnedModel = isPureSystemOne
        ? child.resolvedExecutionSequence?.[0]?.type === 'model' &&
          (child.resolvedExecutionSequence[0].entity as ModelEntity | undefined)?.interactionKind === 'choice'
          ? (child.resolvedExecutionSequence[0].entity as ModelEntity)
          : child.model?.interactionKind === 'choice'
            ? child.model
            : null
        : null;
      const childJournal =
        executionContext?.conversationId && executionContext.generationRunId && executionContext.childId === executionContext.conversationId
          ? await InlineChildJournalAttempt.prepare(
              moduleRef.get(ExecutionJournalService, { strict: false }),
              moduleRef.get(ExecutionTraceService, { strict: false }),
              {
                projectId: executionContext.projectId ?? null,
                principalId: executionContext.userProfileId ?? undefined,
                conversationId: executionContext.conversationId,
                generationRunId: executionContext.generationRunId,
                modelId: isPureSystemOne ? (pinnedModel?.id ?? 'system1:inherited') : model.id,
                signal: abortSignal,
              },
            )
          : undefined;
      if (isPureSystemOne) {
        const explorationStream = this.decisionExplorationStream;
        if (!explorationStream) throw new EngineOperationUnsupportedError('loop', 'child_runtime_unavailable');
        const permittedMcpNames = resolvedCapabilities.toolPermissions.flatMap((p) =>
          (p.kind === 'mcp' || (!p.kind && Boolean(p.mcp))) && p.mcp?.name ? [p.mcp.name] : [],
        );
        const rawExploration = explorationStream.generateStream({
          agent: child,
          model: pinnedModel,
          objective: latest.content,
          workspaceRoot: executionContext?.workspaceRoot ?? null,
          projectId: executionContext?.projectId ?? null,
          permittedMcpNames,
          abortSignal,
          onProviderRequest: childJournal?.beforeDispatch,
        });
        return {
          fullStream: childRuntimeTextStream(childJournal ? childJournal.track(rawExploration) : rawExploration),
          completeAttempt: childJournal?.markNormalStop,
        };
      }
      const context = await prepareChildContext(moduleRef, child, prompt, executionContext, abortSignal);
      const history = turns.slice(0, -1).map((turn) => ({
        id: randomUUID(),
        role: turn.role,
        content: turn.content,
        createdAt: new Date(),
        contextExcluded: false,
      }));
      const resolvedModel = childRuntimeModel(child, model);
      if (resolvedModel.interactionKind === 'choice') {
        const explorationStream = this.decisionExplorationStream;
        if (!explorationStream) throw new EngineOperationUnsupportedError('loop', 'child_runtime_unavailable');
        const permittedMcpNames = resolvedCapabilities.toolPermissions.flatMap((p) =>
          (p.kind === 'mcp' || (!p.kind && Boolean(p.mcp))) && p.mcp?.name ? [p.mcp.name] : [],
        );
        const rawExploration = explorationStream.generateStream({
          agent: child,
          model: resolvedModel,
          objective: latest.content,
          workspaceRoot: executionContext?.workspaceRoot ?? null,
          projectId: executionContext?.projectId ?? null,
          permittedMcpNames,
          abortSignal,
          onProviderRequest: childJournal?.beforeDispatch,
        });
        return {
          fullStream: childRuntimeTextStream(childJournal ? childJournal.track(rawExploration) : rawExploration),
          completeAttempt: childJournal?.markNormalStop,
        };
      }
      const rawStream = runtime.generateStream({
        transcriptRetention: childJournal ? (executionContext as ChargedChildContext | undefined)?.[CHILD_TRANSCRIPT]?.owner : undefined,
        agent: child,
        model: resolvedModel,
        userSettings,
        context: executionContext?.workspaceRoot ? { currentPath: executionContext.workspaceRoot } : undefined,
        parsedPrompt: [{ type: 'text', text: latest.content }],
        history: history as never[],
        memoryContext: context.memoryContext,
        knowledgeContext: context.knowledge.context,
        userProfileId: executionContext?.userProfileId,
        sessionContext,
        projectId: executionContext?.projectId ?? undefined,
        conversationId: executionContext?.conversationId ?? undefined,
        generationRunId: executionContext?.generationRunId ?? undefined,
        traceId: childJournal?.executionId ?? executionContext?.traceId,
        modelCallId: childJournal?.modelCallId,
        onProviderRequest: childJournal?.beforeDispatch,
        agentId: child.id,
        abortSignal,
        subagentExecutionContext: executionContext,
        childExecution: {
          depth,
          maxDepth: executionContext?.maxDepth ?? SubagentExecutorAdapter.MAX_DEPTH,
          maxToolSteps: SubagentExecutorAdapter.MAX_TOOL_STEPS,
          role,
          parentAgentId: executionContext?.parentAgentId ?? parentAgent.id,
          childId: executionContext?.childId ?? randomUUID(),
          policySource: 'inherit_snapshot',
          delegation: 'caller',
          ancestorDeniedEngines: executionContext?.ancestorDeniedEngines ?? [],
          attachedSkills: this.getAttachedSkills(resolvedCapabilities.skills),
          buildTools: async () =>
            this.buildToolsForDepth(
              child,
              model,
              userSettings,
              depth,
              role,
              await this.agentCapabilityResolver.resolve(child.id, executionContext?.projectId as UUID | undefined),
              memoryContext,
              sessionContext,
              abortSignal,
              executionContext,
              workerRuntime,
            ),
        },
      });
      return { fullStream: childRuntimeTextStream(childJournal ? childJournal.track(rawStream) : rawStream), completeAttempt: childJournal?.markNormalStop };
    }
  }

  /**
   * Drives a subagent conversation as one or more model turns. A turn ends
   * either with a final result (normal completion, `submit_result`, or an error)
   * or with an `ask_parent` pause. On pause, this asks the parent agent via the
   * dialogue coordinator, then continues with a fresh turn whose message history
   * carries the assistant's partial output and the parent's answer, so the
   * subagent genuinely resumes reasoning with the answer.
   */
  private async *runSubagentTurns(params: {
    model: ModelEntity;
    systemPrompt: string;
    prompt: string;
    parentAgent: AgentEntity;
    userSettings: UserSettingsEntity;
    depth: number;
    role: 'team-leader' | 'worker';
    subagentId: string;
    memoryContext?: MemoryContextBundle;
    sessionContext?: string;
    abortSignal?: AbortSignal;
    executionContext?: SubagentExecutionContext;
  }): AsyncGenerator<SubagentStreamEvent, SubagentGenerationResult, unknown> {
    const { model, systemPrompt, prompt, parentAgent, userSettings, depth, role, subagentId } = params;

    // Leader path: a team-leader must (1) spawn workers concurrently and (2) stay
    // interruptible so it can answer `ask_parent` questions its workers raise while
    // they run. This is only meaningful when a dialogue coordinator + run id are
    // wired and the provider exposes subagent tools (github-copilot does not).
    const runId = params.executionContext?.generationRunId ?? undefined;
    if (role === 'team-leader' && this.dialogueCoordinator && runId && model.provider?.name !== 'github-copilot-account') {
      return yield* this.runLeaderCoordination({
        ...params,
        runId: runId as UUID,
      });
    }

    const priorTurns: Array<{ role: 'assistant' | 'user'; content: string }> = [];
    const childResults: SubagentGenerationResult[] = [];
    let aggregatedUsage: DomainLanguageModelUsage | undefined;
    let aggregatedProviderMetadata: DomainProviderMetadata | undefined;
    // Bound the number of ask_parent round-trips so a subagent cannot pause the
    // parent indefinitely. Each pause consumes one slot; MAX_TOOL_STEPS bounds
    // the tool steps within a single turn independently.
    const maxParentRoundTrips = SubagentExecutorAdapter.MAX_TOOL_STEPS;
    let roundTrips = 0;

    while (true) {
      const result = await this.startStream(
        model,
        systemPrompt,
        prompt,
        parentAgent,
        userSettings,
        depth,
        role,
        params.memoryContext,
        params.sessionContext,
        params.abortSignal,
        params.executionContext,
        priorTurns.length > 0 ? [...priorTurns] : undefined,
      );

      const generation = yield* this.processStream(
        result,
        subagentId,
        depth,
        parentAgent,
        model,
        userSettings,
        params.abortSignal,
        params.executionContext,
        params.memoryContext,
        params.sessionContext,
      );

      childResults.push(...(generation.results ?? []));
      aggregatedUsage = LanguageModelUsageHelper.add(aggregatedUsage, generation.usage);
      aggregatedProviderMetadata = aggregatedProviderMetadata ?? generation.providerMetadata;

      if (!generation.pausedForParent) {
        return {
          ...generation,
          ...(childResults.length ? { results: childResults } : {}),
          text: generation.text,
          usage: aggregatedUsage,
          finishReason: generation.finishReason,
          providerMetadata: aggregatedProviderMetadata,
        };
      }

      // ask_parent pause: route the question to the parent and resume the turn.
      const pause = generation.pausedForParent;
      roundTrips += 1;

      const answer = yield* this.resolveParentAnswer(pause, subagentId, depth, params.abortSignal, params.executionContext);

      // Record what the subagent said before asking, plus the parent's answer,
      // so the next turn continues the conversation coherently.
      if (generation.text.trim()) priorTurns.push({ role: 'assistant', content: generation.text });
      priorTurns.push({
        role: 'assistant',
        content: `I asked my parent agent: "${pause.question}"`,
      });
      priorTurns.push({
        role: 'user',
        content: `Answer from your parent agent to your question "${pause.question}":\n\n${answer}\n\nContinue your task using this answer. Call submit_result when finished.`,
      });

      if (roundTrips >= maxParentRoundTrips) {
        const error = `Subagent exceeded the maximum number of parent round-trips (${maxParentRoundTrips}).`;
        yield { type: 'subagent-error', subagentId, depth, error };
        return {
          text: `Error: ${error}`,
          error,
          usage: aggregatedUsage,
          providerMetadata: aggregatedProviderMetadata,
        };
      }
    }
  }

  /**
   * Leader coordination loop (team-leader role only).
   *
   * The leader is a SINGLE model stream, but it must:
   *  1. Spawn workers CONCURRENTLY — a `spawn_subagent` tool-call launches a
   *     worker whose stream runs in the background while the leader keeps going.
   *  2. Stay INTERRUPTIBLE — workers may call `ask_parent`, which enqueues a
   *     question on the coordinator. A parent-answer loop runs concurrently with
   *     the leader stream and the workers, draining the queue one question at a
   *     time and producing a leader answer turn per question.
   *
   * All producers (leader stream driver, worker drivers, parent-answer loop) push
   * their events into a single {@link AsyncEventChannel}, which this generator
   * drains and re-yields so the client sees one coherent SubagentStreamEvent flow.
   *
   * The run ends when: the leader stream is done AND every spawned worker has
   * finished AND the coordinator queue is empty (no in-flight answer turn). The
   * parent-answer loop is NOT awaited behind the workers — that would deadlock,
   * since workers block on `ask_parent` waiting for the leader to answer.
   */
  private async *runLeaderCoordination(input: {
    model: ModelEntity;
    systemPrompt: string;
    prompt: string;
    parentAgent: AgentEntity;
    userSettings: UserSettingsEntity;
    depth: number;
    role: 'team-leader' | 'worker';
    subagentId: string;
    runId: UUID;
    memoryContext?: MemoryContextBundle;
    sessionContext?: string;
    abortSignal?: AbortSignal;
    executionContext?: SubagentExecutionContext;
  }): AsyncGenerator<SubagentStreamEvent, SubagentGenerationResult, unknown> {
    let params = input;
    const coordinationAbort = new AbortController();
    params = { ...params, abortSignal: params.abortSignal ? AbortSignal.any([params.abortSignal, coordinationAbort.signal]) : coordinationAbort.signal };
    const { model, systemPrompt, prompt, parentAgent, userSettings, depth, subagentId, runId } = params;
    const cancelQuestions = () => this.dialogueCoordinator?.cancelAll(runId, 'aborted');
    params.abortSignal?.addEventListener('abort', cancelQuestions, { once: true });
    const channel = new AsyncEventChannel<SubagentStreamEvent>({ signal: params.abortSignal });

    let aggregatedUsage: DomainLanguageModelUsage | undefined;
    let aggregatedProviderMetadata: DomainProviderMetadata | undefined;
    let leaderText = '';
    let leaderFinishReason: FinishReason | undefined;
    let leaderError: string | undefined;
    const workerResults: SubagentGenerationResult[] = [];
    const foldResult = (result: SubagentGenerationResult) => {
      aggregatedUsage = LanguageModelUsageHelper.add(aggregatedUsage, result.usage);
      aggregatedProviderMetadata = aggregatedProviderMetadata ?? result.providerMetadata;
    };

    // Track in-flight workers so we know when they all finished.
    const workerTasks = new Set<Promise<void>>();
    const trackWorker = (task: Promise<void>) => {
      workerTasks.add(task);
      void task.finally(() => workerTasks.delete(task)).catch(() => undefined);
    };

    // Accumulated question→answer pairs the leader answered so each answer turn
    // has the full prior dialogue as context (decision 2=b: accumulated context).
    const answeredPairs: Array<{ question: string; answer: string }> = [];

    // ---- Parent-answer loop (concurrent, serialized answers) ----
    let stopAnswerLoop = false;
    const answerLoop = (async () => {
      while (!stopAnswerLoop && !params.abortSignal?.aborted) {
        const pending = await this.dialogueCoordinator?.waitForNext(runId, params.abortSignal);
        if (!pending) {
          // Either aborted or woken with an empty queue; re-check the stop flag.
          if (stopAnswerLoop || params.abortSignal?.aborted) break;
          if (!this.dialogueCoordinator?.hasPending(runId)) continue;
          continue;
        }
        try {
          const { answer, result } = await this.generateLeaderAnswer(pending, answeredPairs, params);
          foldResult(result);
          answeredPairs.push({ question: pending.question, answer });
          await channel.push({
            type: 'subagent-answer',
            subagentId,
            depth,
            questionId: pending.questionId,
            answer,
          });
          this.dialogueCoordinator?.submitAnswer(pending.questionId, answer);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          this.dialogueCoordinator?.failQuestion(pending.questionId, message);
        }
      }
    })();

    // ---- Worker runtime (bridge spawns run in the background) ----
    // The leader keeps streaming while workers execute; the launched task joins
    // `workerTasks`, so completion still waits for every worker.
    const workerRuntime: SubagentWorkerRuntime = {
      launch: async (args) => {
        const input = args as SubagentToolCallArgs;
        if (!input.prompt || !input.systemPrompt) throw new Error('spawn_subagent requires prompt and systemPrompt');
        const workerId = input.name || randomUUID();
        trackWorker(
          this.driveWorker(input.prompt, input.systemPrompt, depth + 1, channel, foldResult, {
            ...params,
            name: input.name,
          }),
        );
        return { workerId, status: 'running' };
      },
    };

    // ---- Leader stream driver (drives the single leader stream) ----
    const leaderDriver = (async () => {
      try {
        const stream = await this.startStream(
          model,
          systemPrompt,
          prompt,
          parentAgent,
          userSettings,
          depth,
          'team-leader',
          params.memoryContext,
          params.sessionContext,
          params.abortSignal,
          params.executionContext,
          undefined,
          workerRuntime,
        );
        const discoveryCalls = new Map<string, { toolName: string; input: unknown }>();
        for await (const chunk of stream.fullStream) {
          const control = this.discoveryControl(chunk, discoveryCalls);
          if (control?.control === 'submit_result') {
            stream.completeAttempt?.();
            leaderText = control.result;
            break;
          }
          if (params.abortSignal?.aborted) break;
          if (chunk.type === 'text-delta') {
            leaderText += chunk.text;
            await channel.push({
              type: 'subagent-text-delta',
              subagentId,
              depth,
              text: chunk.text,
            });
          } else if (chunk.type === 'tool-call' && !('invalid' in chunk && chunk.invalid) && chunk.toolName === 'spawn_subagent') {
            const input = chunk.input as SubagentToolCallArgs;
            await channel.push({
              type: 'subagent-tool-call',
              subagentId,
              depth,
              toolName: chunk.toolName,
              args: chunk.input,
            });
            if (!input.prompt || !input.systemPrompt) {
              await channel.push({
                type: 'subagent-error',
                subagentId,
                depth,
                error: 'spawn_subagent requires prompt and systemPrompt',
              });
              continue;
            }
            // Launch the worker CONCURRENTLY; do not block the leader stream on it.
            trackWorker(
              this.driveWorker(
                input.prompt,
                input.systemPrompt,
                depth + 1,
                channel,
                (result) => {
                  workerResults.push(result);
                  foldResult(result);
                },
                { ...params, name: input.name },
              ),
            );
          } else if (chunk.type === 'tool-call' && !('invalid' in chunk && chunk.invalid) && chunk.toolName === 'submit_result') {
            stream.completeAttempt?.();
            await channel.push({
              type: 'subagent-tool-call',
              subagentId,
              depth,
              toolName: chunk.toolName,
              args: chunk.input,
            });
            leaderText = String((chunk.input as { result?: unknown }).result || '');
            break;
          } else if (chunk.type === 'tool-call') {
            await channel.push({
              type: 'subagent-tool-call',
              subagentId,
              depth,
              toolName: chunk.toolName,
              args: chunk.input,
            });
          } else if (chunk.type === 'finish') {
            aggregatedUsage = LanguageModelUsageHelper.add(aggregatedUsage, this.toDomainUsage(chunk.totalUsage));
            leaderFinishReason = chunk.finishReason;
            aggregatedProviderMetadata =
              aggregatedProviderMetadata ?? this.toDomainProviderMetadata((chunk as { providerMetadata?: ProviderMetadata }).providerMetadata);
          } else if (chunk.type === 'finish-step') {
            leaderFinishReason = leaderFinishReason ?? chunk.finishReason;
            aggregatedProviderMetadata = aggregatedProviderMetadata ?? this.toDomainProviderMetadata(chunk.providerMetadata);
          }
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        leaderError = message;
        await channel.push({
          type: 'subagent-error',
          subagentId,
          depth,
          error: message,
        });
      }
    })();

    // ---- Completion watcher ----
    // Close the channel once the leader stream is done AND all workers finished
    // AND the queue is empty. The answer loop is stopped explicitly (it would
    // otherwise wait forever on an empty queue).
    const completion = (async () => {
      try {
        await leaderDriver;
        // A worker blocked on `ask_parent` stays in `workerTasks` until answered,
        // so waiting for all worker tasks to settle also drains the queue: each
        // pending question corresponds to a live worker awaiting the answer loop.
        while (workerTasks.size > 0) {
          await Promise.race([...workerTasks]);
        }
      } finally {
        stopAnswerLoop = true;
        // Wake the answer loop so it observes the stop flag and exits. Any question
        // still queued at this point (only under abort) is cancelled so no worker hangs.
        this.dialogueCoordinator?.cancelAll(runId, 'completed');
        await answerLoop.catch(() => undefined);
        channel.close();
      }
    })().catch((error) => channel.cancel(error));

    try {
      for await (const event of channel) {
        yield event;
      }
    } catch (error) {
      if (!params.abortSignal?.aborted) throw error;
    } finally {
      coordinationAbort.abort();
      channel.cancel(new Error('Subagent event observer closed'));
      this.dialogueCoordinator?.cancelAll(runId, 'aborted');
      await Promise.allSettled([leaderDriver, completion]);
      await Promise.allSettled([...workerTasks]);
      params.abortSignal?.removeEventListener('abort', cancelQuestions);
    }

    return {
      text: leaderText,
      results: workerResults,
      ...(leaderError ? { error: leaderError } : {}),
      usage: aggregatedUsage,
      finishReason: leaderFinishReason,
      providerMetadata: aggregatedProviderMetadata,
    };
  }

  /**
   * Drives one worker to completion in the background, pushing its
   * SubagentStreamEvents into the shared channel and folding its usage into the
   * leader's aggregate. Workers may call `ask_parent`; those questions land on
   * the coordinator and are answered by the leader's parent-answer loop.
   */
  private async driveWorker(
    prompt: string,
    systemPrompt: string,
    depth: number,
    channel: AsyncEventChannel<SubagentStreamEvent>,
    foldResult: (result: SubagentGenerationResult) => void,
    params: {
      model: ModelEntity;
      parentAgent: AgentEntity;
      userSettings: UserSettingsEntity;
      subagentId: string;
      name?: string;
      memoryContext?: MemoryContextBundle;
      sessionContext?: string;
      abortSignal?: AbortSignal;
      executionContext?: SubagentExecutionContext;
    },
  ): Promise<void> {
    if (depth >= (params.executionContext?.maxDepth ?? SubagentExecutorAdapter.MAX_DEPTH)) {
      await channel.push({
        type: 'subagent-error',
        subagentId: params.subagentId,
        depth,
        error: 'Maximum subagent depth reached',
      });
      return;
    }
    try {
      const worker = this.executeSubagentStream({
        parentAgent: params.parentAgent,
        model: params.model,
        prompt,
        systemPrompt,
        name: params.name,
        depth,
        role: 'worker',
        userSettings: params.userSettings,
        memoryContext: params.memoryContext,
        sessionContext: params.sessionContext,
        abortSignal: params.abortSignal,
        executionContext: params.executionContext,
      });
      let next = await worker.next();
      while (!next.done) {
        await channel.push(next.value);
        next = await worker.next();
      }
      if (next.value) foldResult(next.value);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      foldResult({ text: '', error: message });
      await channel.push({
        type: 'subagent-error',
        subagentId: params.subagentId,
        depth,
        error: message,
      });
    }
  }

  /**
   * Generates ONE leader answer turn for a worker's `ask_parent` question.
   *
   * Reuses the leader's own systemPrompt and a growing accumulated context of
   * prior question→answer pairs (decision 2=b). The answer turn must produce only
   * the answer text and must NOT itself pause on `ask_parent` (recursion guard) —
   * `ask_parent` is stripped from the answer turn by driving the stream and
   * ignoring any `ask_parent` tool-call, folding only text/usage.
   */
  private async generateLeaderAnswer(
    pending: {
      questionId: string;
      question: string;
      context?: string;
      depth: number;
      subagentId: string;
    },
    answeredPairs: Array<{ question: string; answer: string }>,
    params: {
      model: ModelEntity;
      systemPrompt: string;
      prompt: string;
      parentAgent: AgentEntity;
      userSettings: UserSettingsEntity;
      depth: number;
      memoryContext?: MemoryContextBundle;
      sessionContext?: string;
      abortSignal?: AbortSignal;
      executionContext?: SubagentExecutionContext;
    },
  ): Promise<{ answer: string; result: SubagentGenerationResult }> {
    const dialogueRunId = params.executionContext?.generationRunId;
    const releaseContextUse = dialogueRunId ? this.dialogueCoordinator?.beginContextUse(dialogueRunId as UUID) : undefined;
    try {
      if (dialogueRunId) {
        // Reserve references and the formatting allowance before constructing growing prompt copies.
        const contextParts = [
          params.prompt,
          pending.question,
          pending.context ?? '',
          pending.questionId,
          pending.subagentId,
          'One of your workers is blocked and asked you this question: Additional context from the worker: Answer the question directly and concisely so the worker can continue. Reply with ONLY the answer text — do not call any tools.',
          ' '.repeat(128),
        ];
        for (const pair of answeredPairs) contextParts.push(pair.question, pair.answer, 'A worker asked: ""');
        await this.dialogueCoordinator?.consumeContext(dialogueRunId as UUID, contextParts);
      }
      const priorContext: Array<{ role: 'assistant' | 'user'; content: string }> = [];
      for (const pair of answeredPairs) {
        priorContext.push({
          role: 'user',
          content: `A worker asked: "${pair.question}"`,
        });
        priorContext.push({ role: 'assistant', content: pair.answer });
      }
      const contextSuffix = pending.context ? `\n\nAdditional context from the worker:\n${pending.context}` : '';
      priorContext.push({
        role: 'user',
        content:
          `[dialogue-source questionId=${pending.questionId} subagentId=${pending.subagentId}]\nOne of your workers is blocked and asked you this question:\n\n"${pending.question}"${contextSuffix}\n\n` +
          'Answer the question directly and concisely so the worker can continue. Reply with ONLY the answer text — do not call any tools.',
      });

      const stream = await this.startStream(
        params.model,
        params.systemPrompt,
        params.prompt,
        params.parentAgent,
        params.userSettings,
        params.depth,
        'team-leader',
        params.memoryContext,
        params.sessionContext,
        params.abortSignal,
        { ...params.executionContext, answeringParentQuestion: true } as InlineSubagentExecutionContext,
        priorContext,
      );

      let answer = '';
      let usage: DomainLanguageModelUsage | undefined;
      let finishReason: FinishReason | undefined;
      let providerMetadata: DomainProviderMetadata | undefined;
      const discoveryCalls = new Map<string, { toolName: string; input: unknown }>();
      for await (const chunk of stream.fullStream) {
        const control = this.discoveryControl(chunk, discoveryCalls);
        if (control?.control === 'submit_result') {
          if (dialogueRunId) this.dialogueCoordinator?.retainAnswerFragment(dialogueRunId as UUID, control.result);
          answer = control.result;
          continue;
        }
        if (chunk.type === 'text-delta') {
          if (dialogueRunId) this.dialogueCoordinator?.retainAnswerFragment(dialogueRunId as UUID, chunk.text);
          answer += chunk.text;
        } else if (chunk.type === 'tool-call' && !('invalid' in chunk && chunk.invalid) && chunk.toolName === 'submit_result') {
          // If the leader mistakenly submits a result, treat it as the answer text.
          const submitted = String((chunk.input as { result?: unknown }).result || answer);
          if (dialogueRunId) this.dialogueCoordinator?.retainAnswerFragment(dialogueRunId as UUID, submitted);
          answer = submitted;
        } else if (chunk.type === 'finish') {
          usage = LanguageModelUsageHelper.add(usage, this.toDomainUsage(chunk.totalUsage));
          finishReason = chunk.finishReason;
          providerMetadata = providerMetadata ?? this.toDomainProviderMetadata((chunk as { providerMetadata?: ProviderMetadata }).providerMetadata);
        } else if (chunk.type === 'finish-step') {
          finishReason = finishReason ?? chunk.finishReason;
          providerMetadata = providerMetadata ?? this.toDomainProviderMetadata(chunk.providerMetadata);
        }
        // All other tool-calls (including ask_parent) are ignored on the answer turn
        // so the leader cannot recurse into another pause while answering.
      }

      const finalAnswer = answer.trim() || 'Proceed using your best judgement.';
      return {
        answer: finalAnswer,
        result: { text: finalAnswer, usage, finishReason, providerMetadata },
      };
    } finally {
      releaseContextUse?.();
    }
  }

  /**
   * Resolves an `ask_parent` question by enqueueing it on the dialogue
   * coordinator and awaiting the parent's answer. Emits `subagent-answer` on
   * success. On cancellation/error (or when no coordinator is wired), returns a
   * best-effort textual answer so the subagent can still make progress.
   */
  private async *resolveParentAnswer(
    pause: { questionId: string; question: string; context?: string },
    subagentId: string,
    depth: number,
    abortSignal?: AbortSignal,
    executionContext?: SubagentExecutionContext,
  ): AsyncGenerator<SubagentStreamEvent, string, unknown> {
    const runId = (executionContext as InlineSubagentExecutionContext | undefined)?.parentDialogueRunId ?? executionContext?.generationRunId ?? undefined;
    if (!this.dialogueCoordinator || !runId) {
      const answer = 'No parent agent is available to answer; proceed using your best judgement.';
      yield {
        type: 'subagent-answer',
        subagentId,
        depth,
        questionId: pause.questionId,
        answer,
      };
      return answer;
    }

    const { promise } = this.dialogueCoordinator.enqueueQuestionWithId({
      runId: runId as UUID,
      questionId: pause.questionId,
      subagentId,
      depth,
      question: pause.question,
      context: pause.context,
      // Bound the wait: the run-level abort OR a defensive timeout releases the
      // question so a worker never blocks forever if the parent never answers.
      abortSignal: this.buildAbortSignal(SubagentExecutorAdapter.ASK_PARENT_TIMEOUT_MS, abortSignal),
    });

    const outcome = await promise;
    if (outcome.status === 'answered') {
      yield {
        type: 'subagent-answer',
        subagentId,
        depth,
        questionId: pause.questionId,
        answer: outcome.answer,
      };
      return outcome.answer;
    }
    const answer =
      outcome.status === 'cancelled'
        ? `The parent could not answer (${outcome.reason ?? 'cancelled'}); proceed using your best judgement or call submit_result.`
        : `The parent failed to answer (${outcome.error}); proceed using your best judgement or call submit_result.`;
    yield {
      type: 'subagent-answer',
      subagentId,
      depth,
      questionId: pause.questionId,
      answer,
    };
    return answer;
  }

  /**
   * Reads the control envelope of a subagent verb delivered through execute_tools / execute_tool.
   * Preliminary results are progress only and never drive turn control.
   */
  private discoveryControl(chunk: TextStreamPart<ToolSet>, calls: Map<string, { toolName: string; input: unknown }>): SubagentControl | undefined {
    if (chunk.type === 'tool-call' && (chunk.toolName === 'execute_tools' || chunk.toolName === 'execute_tool'))
      calls.set(chunk.toolCallId, { toolName: chunk.toolName, input: chunk.input });
    if (chunk.type !== 'tool-result' || ('preliminary' in chunk && chunk.preliminary)) return undefined;
    return readSubagentControl(calls.get(chunk.toolCallId), chunk.output);
  }

  /** Folds the terminal result of a spawn delivered through execute_tools / execute_tool. */
  private spawnResultText(chunk: TextStreamPart<ToolSet>, calls: Map<string, { toolName: string; input: unknown }>): string | undefined {
    if (chunk.type !== 'tool-result' || ('preliminary' in chunk && chunk.preliminary)) return undefined;
    const call = calls.get(chunk.toolCallId);
    if (!call || !['spawn_subagent', 'spawn_subagent_team'].includes(subagentVerbOf(call))) return undefined;
    const text = (chunk.output as { text?: unknown } | undefined)?.text;
    return typeof text === 'string' && text.trim() ? text : undefined;
  }

  private async *processStream(
    result: { fullStream: AsyncIterable<TextStreamPart<ToolSet>>; completeAttempt?: () => void },
    subagentId: string,
    depth: number,
    parentAgent: AgentEntity,
    model: ModelEntity,
    userSettings: UserSettingsEntity,
    abortSignal?: AbortSignal,
    executionContext?: SubagentExecutionContext,
    memoryContext?: MemoryContextBundle,
    sessionContext?: string,
  ): AsyncGenerator<SubagentStreamEvent, ProcessTurnResult> {
    let accumulatedText = '';
    const childResults: SubagentGenerationResult[] = [];
    let usage: DomainLanguageModelUsage | undefined;
    let finishReason: FinishReason | undefined;
    let providerMetadata: DomainProviderMetadata | undefined;

    const discoveryCalls = new Map<string, { toolName: string; input: unknown }>();
    for await (const chunk of result.fullStream) {
      const transcript = (executionContext as ChargedChildContext | undefined)?.[CHILD_TRANSCRIPT];
      if (transcript) transcript.owner.append(transcript.parts, chunk as StoredStreamPart);
      const control = this.discoveryControl(chunk, discoveryCalls);
      if (control?.control === 'submit_result') {
        result.completeAttempt?.();
        accumulatedText = control.result;
        break;
      }
      const subagentEvent = chunk.type === 'tool-result' ? readSubagentEvent(chunk.output) : undefined;
      if (subagentEvent) {
        // Progress of a spawn streamed through execute_tool; the terminal result
        // arrives as the final tool result below.
        yield subagentEvent;
        continue;
      }
      if (control?.control === 'ask_parent') {
        // The bridge packaged the question instead of blocking; pause this
        // turn so the loop can resolve it and resume with the answer.
        yield {
          type: 'subagent-tool-call',
          subagentId,
          depth,
          toolName: 'ask_parent',
          args: { question: control.question, ...(control.context ? { context: control.context } : {}) },
        };
        yield {
          type: 'subagent-question',
          subagentId,
          depth,
          questionId: control.questionId,
          question: control.question,
          ...(control.context ? { context: control.context } : {}),
        };
        result.completeAttempt?.();
        return {
          text: accumulatedText,
          usage,
          finishReason,
          providerMetadata,
          results: childResults,
          pausedForParent: { questionId: control.questionId, question: control.question, context: control.context },
        };
      }
      const spawnText = this.spawnResultText(chunk, discoveryCalls);
      if (spawnText) accumulatedText += `\n[Subagent result]: ${spawnText}\n`;
      if (chunk.type === 'text-delta') {
        accumulatedText += chunk.text;
        yield {
          type: 'subagent-text-delta',
          subagentId,
          depth,
          text: chunk.text,
        };
      } else if (
        chunk.type === 'tool-call' &&
        !('invalid' in chunk && chunk.invalid) &&
        model.provider?.name !== 'github-copilot-account' &&
        chunk.toolName === 'ask_advisor'
      ) {
        const childResult = yield* this.consultAdvisorAsSubagent(chunk.input, parentAgent, subagentId, depth, userSettings, abortSignal, executionContext);
        accumulatedText += `\n[Advisor result]: ${childResult.text}\n`;
        usage = LanguageModelUsageHelper.add(usage, childResult.usage);
        providerMetadata = providerMetadata ?? childResult.providerMetadata;
      } else if (
        chunk.type === 'tool-call' &&
        !('invalid' in chunk && chunk.invalid) &&
        model.provider?.name !== 'github-copilot-account' &&
        (SUBAGENT_TOOL_NAMES as readonly string[]).includes(chunk.toolName)
      ) {
        if (chunk.toolName === 'ask_parent') {
          const input = chunk.input as {
            question?: unknown;
            context?: unknown;
          };
          const question = String(input.question ?? '').trim();
          const context = input.context !== undefined ? String(input.context) : undefined;
          const questionId = randomUUID();
          yield {
            type: 'subagent-tool-call',
            subagentId,
            depth,
            toolName: chunk.toolName,
            args: chunk.input,
          };
          if (!question) {
            // Malformed call: surface an error result inline and let the turn continue.
            accumulatedText += '\n[ask_parent error]: a non-empty "question" is required.\n';
            continue;
          }
          yield {
            type: 'subagent-question',
            subagentId,
            depth,
            questionId,
            question,
            context,
          };
          result.completeAttempt?.();
          // Stop this turn and hand control back to the turn loop, which will
          // fetch the parent's answer and resume with a fresh turn.
          return {
            text: accumulatedText,
            usage,
            finishReason,
            providerMetadata,
            results: childResults,
            pausedForParent: { questionId, question, context },
          };
        }

        if (chunk.toolName === 'submit_result') {
          result.completeAttempt?.();
          yield {
            type: 'subagent-tool-call',
            subagentId,
            depth,
            toolName: chunk.toolName,
            args: chunk.input,
          };
          accumulatedText = String((chunk.input as { result?: unknown }).result || '');
          break;
        }

        const childResult = yield* this.handleSubagentToolCall(
          chunk.toolName,
          chunk.input,
          parentAgent,
          model,
          userSettings,
          subagentId,
          depth,
          abortSignal,
          executionContext,
          memoryContext,
          sessionContext,
        );
        childResults.push(childResult);
        accumulatedText += `\n[Subagent result]: ${childResult.text}\n`;
        usage = LanguageModelUsageHelper.add(usage, childResult.usage);
        providerMetadata = providerMetadata ?? childResult.providerMetadata;
      } else if (chunk.type === 'tool-error') {
        yield {
          type: 'subagent-error',
          subagentId,
          depth,
          error: chunk.error instanceof Error ? chunk.error.message : String(chunk.error),
        };
      } else if (chunk.type === 'tool-call') {
        yield {
          type: 'subagent-tool-call',
          subagentId,
          depth,
          toolName: chunk.toolName,
          args: chunk.input,
        };
      } else if (chunk.type === 'finish') {
        usage = LanguageModelUsageHelper.add(usage, this.toDomainUsage(chunk.totalUsage));
        finishReason = chunk.finishReason;
        providerMetadata = providerMetadata ?? this.toDomainProviderMetadata((chunk as { providerMetadata?: ProviderMetadata }).providerMetadata);
      } else if (chunk.type === 'finish-step') {
        finishReason = finishReason ?? chunk.finishReason;
        providerMetadata = providerMetadata ?? this.toDomainProviderMetadata(chunk.providerMetadata);
      }
    }

    if (!accumulatedText.trim() && finishReason === 'tool-calls') {
      const error = `Subagent stopped after tool calls without a final result (maximum ${SubagentExecutorAdapter.MAX_TOOL_STEPS} tool steps).`;
      yield { type: 'subagent-error', subagentId, depth, error };
      return { text: `Error: ${error}`, error, usage, finishReason, providerMetadata };
    }
    return { text: accumulatedText, usage, finishReason, providerMetadata, ...(childResults.length ? { results: childResults } : {}) };
  }

  private toDomainProviderMetadata(metadata?: ProviderMetadata): DomainProviderMetadata | undefined {
    return metadata ? ({ ...metadata } as DomainProviderMetadata) : undefined;
  }

  private toDomainUsage(usage?: LanguageModelUsage): DomainLanguageModelUsage | undefined {
    if (!usage) return undefined;
    return {
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      totalTokens: usage.totalTokens,
      reasoningTokens: usage.reasoningTokens,
      cachedInputTokens: usage.cachedInputTokens,
    };
  }

  private async *handleSubagentToolCall(
    toolName: string,
    args: unknown,
    parentAgent: AgentEntity,
    model: ModelEntity,
    userSettings: UserSettingsEntity,
    subagentId: string,
    currentDepth: number,
    abortSignal?: AbortSignal,
    executionContext?: SubagentExecutionContext,
    memoryContext?: MemoryContextBundle,
    sessionContext?: string,
  ): AsyncGenerator<SubagentStreamEvent, SubagentGenerationResult, unknown> {
    const typedArgs = args as SubagentToolCallArgs;

    if (toolName === 'spawn_subagent') {
      if (!typedArgs.prompt || !typedArgs.systemPrompt) {
        yield {
          type: 'subagent-error',
          subagentId,
          depth: currentDepth,
          error: 'spawn_subagent requires prompt and systemPrompt',
        };
        return { text: '' };
      }
      return yield* this.executeSubagentStream({
        parentAgent,
        model,
        prompt: typedArgs.prompt,
        name: typedArgs.name,
        systemPrompt: typedArgs.systemPrompt,
        depth: currentDepth + 1,
        role: 'worker',
        userSettings,
        memoryContext,
        sessionContext,
        abortSignal,
        executionContext,
      });
    }

    if (toolName === 'spawn_subagent_team') {
      if (!typedArgs.objective || !typedArgs.suggestedTasks || !typedArgs.leaderSystemPrompt) {
        yield {
          type: 'subagent-error',
          subagentId,
          depth: currentDepth,
          error: 'spawn_subagent_team requires objective, suggestedTasks and leaderSystemPrompt',
        };
        return { text: '' };
      }
      return yield* this.executeTeamStream({
        parentAgent,
        model,
        objective: typedArgs.objective,
        suggestedTasks: typedArgs.suggestedTasks,
        leaderSystemPrompt: typedArgs.leaderSystemPrompt,
        leaderName: typedArgs.leaderName,
        depth: currentDepth + 1,
        userSettings,
        memoryContext,
        sessionContext,
        abortSignal,
        executionContext,
      });
    }

    return { text: '' };
  }

  /**
   * Runs `ask_advisor` from within a nested subagent/team turn. The advisor consultation
   * increments depth (bounded by MAX_DEPTH inside AdvisorExecutorAdapter) and its events are
   * re-emitted as subagent-* events so the nested stream stays a single SubagentStreamEvent flow.
   */
  private async *consultAdvisorAsSubagent(
    input: unknown,
    parentAgent: AgentEntity,
    subagentId: string,
    depth: number,
    userSettings: UserSettingsEntity,
    abortSignal?: AbortSignal,
    executionContext?: SubagentExecutionContext,
  ): AsyncGenerator<SubagentStreamEvent, SubagentGenerationResult, unknown> {
    const args = input as {
      advisorId?: string;
      advisorName?: string;
      question?: string;
      context?: string;
    };
    const advisorStream = this.advisorExecutor.consultAdvisorStream({
      callerAgent: parentAgent,
      advisorRef: { id: args.advisorId, name: args.advisorName },
      question: args.question ?? '',
      context: args.context,
      depth: depth + 1,
      userSettings,
      abortSignal,
      executionContext,
    });

    let next = await advisorStream.next();
    while (!next.done) {
      const event = next.value;
      if (event.type === 'advisor-text-delta') {
        yield {
          type: 'subagent-text-delta',
          subagentId,
          depth,
          text: event.text,
        };
      } else if (event.type === 'advisor-tool-call') {
        yield {
          type: 'subagent-tool-call',
          subagentId,
          depth,
          toolName: event.toolName,
          args: event.args,
        };
      } else if (event.type === 'advisor-error') {
        yield { type: 'subagent-error', subagentId, depth, error: event.error };
      }
      next = await advisorStream.next();
    }
    const result = next.value ?? { text: '' };
    return {
      text: result.text,
      usage: result.usage,
      finishReason: result.finishReason,
      providerMetadata: result.providerMetadata,
    };
  }

  private buildAbortSignal(timeoutMs?: number, abortSignal?: AbortSignal): AbortSignal | undefined {
    const signals: AbortSignal[] = [];
    if (timeoutMs && timeoutMs > 0) signals.push(AbortSignal.timeout(timeoutMs));
    if (abortSignal) signals.push(abortSignal);
    if (signals.length === 0) return undefined;
    if (signals.length === 1) return signals[0];
    return AbortSignal.any(signals);
  }

  private getSkillRefs(skills: SkillWithFiles[]): string[] {
    return skills.flatMap((skill) => [skill.id, skill.name]).filter(Boolean);
  }

  private getAttachedSkills(skills: SkillWithFiles[]): AttachedSkillMetadata[] {
    return skills.map((skill) => ({
      id: skill.id,
      name: skill.name,
      description: skill.description,
      files: ((skill.files ?? []) as Array<{ path: string }>).map((file) => ({
        path: file.path,
      })),
    }));
  }
}
