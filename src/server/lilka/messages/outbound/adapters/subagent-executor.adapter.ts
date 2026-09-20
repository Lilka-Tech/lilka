import { randomUUID } from 'node:crypto';
import { Injectable, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import type { FinishReason, LanguageModelUsage, ProviderMetadata, TextStreamPart, ToolSet } from 'ai';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { CognitiveOperationUnsupportedError } from '@/server/lilka/cognitive-runtime/domain/services/cognitive-operation-error';
import type { MemoryContextBundle } from '@/server/lilka/memories/domain/services/memory-context.types';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import type { SkillWithFiles } from '@/server/lilka/skills/domain/repositories/skill.repository';
import { LifecycleHookEmitter } from '@/server/lilka/system-behaviors/application/services/lifecycle-hook-emitter.service';
import { CONVERSATION_WORKSPACE_TOOL_NAMES } from '@/server/lilka/tools/outbound/tools/lilka/conversation.tools';
import type { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { LanguageModelUsageHelper } from '@/server/shared/helpers/language-model-usage.helper';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import { applyAiCallSettingsPolicy } from '@/server/shared/modules/ai/ai-call-settings-policy';
import { loadAiRuntime } from '@/server/shared/modules/ai/ai-runtime';
import { assertSystem2Allowed, System1OnlyUnsupportedError } from '@/server/shared/modules/ai/system2-execution-policy';
import type { AiModelConfig } from '@/server/shared/types/ai-provider.type';
import { resolveChildExecutionLimits } from '@/server/shared/types/cognitive-policy';
import type {
  AttachedSkillMetadata,
  DomainLanguageModelUsage,
  DomainProviderMetadata,
  SubagentDiscoveryContext,
  SubagentGenerationResult,
  SubagentStreamEvent,
} from '@/server/shared/types/message-generation.type';
import { SUBAGENT_TOOL_NAMES } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import { AdvisorExecutorContract } from '../../domain/contracts/advisor-executor.contract';
import { AiContract } from '../../domain/contracts/ai.contract';
import { ProgressiveInstructionContract } from '../../domain/contracts/progressive-instruction.contract';
import { type SubagentExecutionContext, SubagentExecutorContract } from '../../domain/contracts/subagent-executor.contract';
import { ToolSetBuilderContract } from '../../domain/contracts/tool-set-builder.contract';
import type { ResolvedAgentCapabilities } from '../../domain/services/agent-capability-resolver.service';
import { AgentCapabilityResolverService } from '../../domain/services/agent-capability-resolver.service';
import { buildDirectSkillInstructionBlocks } from '../../domain/services/capability-context.formatter';
import { resolveEffectiveContextWindow } from '../../domain/services/context-window-policy';
import {
  guideInstructionBlocks,
  type InstructionBlock,
  memoryInstructionBlocks,
  projectInstructionsInstructionBlock,
  renderInstructionBlock,
  resolveSystemMessageMode,
} from '../../domain/services/instruction-context';
import { SubagentDialogueCoordinator } from '../../domain/services/subagent-dialogue-coordinator.service';
import { drainSubagentStream } from '../../domain/services/subagent-discovery.helper';
import {
  assertChildGenerationBoundary,
  childDeniedEngines,
  childRuntimeModel,
  childRuntimeTextStream,
  prepareChildContext,
  snapshotChildAgent,
} from './cognitive-child-stream';
import { GitHubCopilotStreamAdapter } from './github-copilot-stream.adapter';

type SubagentToolCallArgs = {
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
class AsyncEventChannel<T> implements AsyncIterable<T> {
  private readonly buffer: T[] = [];
  private closed = false;
  private resolveNext?: () => void;

  push(item: T): void {
    if (this.closed) return;
    this.buffer.push(item);
    this.resolveNext?.();
    this.resolveNext = undefined;
  }

  close(): void {
    this.closed = true;
    this.resolveNext?.();
    this.resolveNext = undefined;
  }

  async *[Symbol.asyncIterator](): AsyncGenerator<T> {
    while (true) {
      if (this.buffer.length > 0) {
        yield this.buffer.shift() as T;
        continue;
      }
      if (this.closed) return;
      await new Promise<void>((resolve) => {
        this.resolveNext = resolve;
      });
    }
  }
}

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
  static readonly MAX_TOOL_STEPS = 8;
  /**
   * Defensive upper bound on how long a subagent waits for its parent to answer
   * an `ask_parent` question. Cancellation of the run releases the wait sooner;
   * this only prevents an indefinite hang if the parent never drains the queue.
   */
  static readonly ASK_PARENT_TIMEOUT_MS = 5 * 60 * 1000;

  constructor(
    @InjectPinoLogger(SubagentExecutorAdapter.name)
    private readonly logger: PinoLogger,
    private readonly aiPort: AiPort,
    private readonly toolSetBuilder: ToolSetBuilderContract,
    private readonly progressiveInstructionService: ProgressiveInstructionContract,
    private readonly agentCapabilityResolver: AgentCapabilityResolverService,
    private readonly githubCopilotStream: GitHubCopilotStreamAdapter,
    private readonly advisorExecutor: AdvisorExecutorContract,
    @Optional() private readonly lifecycleHooks?: LifecycleHookEmitter,
    @Optional() private readonly dialogueCoordinator?: SubagentDialogueCoordinator,
    @Optional() private readonly moduleRef?: ModuleRef,
  ) {}

  async *executeSubagentStream(inputParams: {
    parentAgent: AgentEntity;
    model: ModelEntity;
    prompt: string;
    systemPrompt: string;
    depth: number;
    role?: 'team-leader' | 'worker';
    userSettings: UserSettingsEntity;
    memoryContext?: MemoryContextBundle;
    sessionContext?: string;
    guideContext?: import('@/server/lilka/guides/domain/guide.types').ResolvedGuideContext;
    abortSignal?: AbortSignal;
    executionContext?: SubagentExecutionContext;
  }): AsyncGenerator<SubagentStreamEvent, SubagentGenerationResult, unknown> {
    let params = inputParams;
    if (params.parentAgent.cognitivePolicy) {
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
          maxDepth: Math.min(resolveChildExecutionLimits(parent.cognitivePolicy).maxDepth, params.executionContext?.maxDepth ?? Number.POSITIVE_INFINITY),
        },
      };
      assertChildGenerationBoundary(parent, params.parentAgent);
    } else {
      if (params.parentAgent.executionStrategy === 'system_1_only') throw new System1OnlyUnsupportedError('generative_subagent');
      assertSystem2Allowed('generative_subagent');
    }
    const { parentAgent, model, prompt, systemPrompt, depth, role = 'worker', userSettings, memoryContext, sessionContext, guideContext } = params;
    const subagentId = randomUUID();
    if (parentAgent.cognitivePolicy) params.executionContext = { ...params.executionContext, childId: subagentId };

    if (depth >= (params.executionContext?.maxDepth ?? SubagentExecutorAdapter.MAX_DEPTH)) {
      this.logger.warn(`Max depth reached: ${depth} for subagent ${subagentId}`);
      yield { type: 'subagent-error', subagentId, depth, error: 'Maximum subagent depth reached' };
      return { text: 'Error: Maximum subagent depth reached' };
    }

    this.logger.info(`Starting subagent ${subagentId} at depth ${depth}`);
    this.emitSubagentHook('SubagentStart', params.executionContext, role);
    yield { type: 'subagent-start', subagentId, depth, role: systemPrompt };

    try {
      const generation = yield* this.runSubagentTurns({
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
        guideContext,
        abortSignal: params.abortSignal,
        executionContext: params.executionContext,
      });

      if (generation.usage && model && !parentAgent.cognitivePolicy) {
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

      yield { type: 'subagent-done', subagentId, depth, result: generation.text };
      return generation;
    } finally {
      this.emitSubagentHook('SubagentStop', params.executionContext, role);
    }
  }

  private emitSubagentHook(
    hookEvent: 'SubagentStart' | 'SubagentStop',
    executionContext?: { projectId?: string | null; conversationId?: string | null },
    subagentType?: string,
  ): void {
    if (!this.lifecycleHooks || !executionContext?.projectId) return;
    this.lifecycleHooks.emit({
      hookEvent,
      projectId: executionContext.projectId,
      conversationId: executionContext.conversationId ?? undefined,
      sessionId: executionContext.conversationId ?? undefined,
      subagentType,
    });
  }

  async *executeTeamStream(params: {
    parentAgent: AgentEntity;
    model: ModelEntity;
    objective: string;
    suggestedTasks: string[];
    leaderSystemPrompt: string;
    depth: number;
    userSettings: UserSettingsEntity;
    memoryContext?: MemoryContextBundle;
    sessionContext?: string;
    guideContext?: import('@/server/lilka/guides/domain/guide.types').ResolvedGuideContext;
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
      guideContext,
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
      depth,
      role: 'team-leader',
      userSettings,
      memoryContext,
      sessionContext,
      guideContext,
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
    guideContext?: import('@/server/lilka/guides/domain/guide.types').ResolvedGuideContext,
    abortSignal?: AbortSignal,
    executionContext?: SubagentExecutionContext,
  ): Promise<ToolSet> {
    const projectId = executionContext ? (executionContext.projectId ?? undefined) : (parentAgent.scopeProjectId ?? undefined);
    const conversationId = executionContext?.conversationId ?? undefined;
    const permissions = resolvedCapabilities.toolPermissions.filter((permission) => {
      const name = permission.tool?.name;
      if (!projectId && name && (CONVERSATION_WORKSPACE_TOOL_NAMES as readonly string[]).includes(name)) return false;
      return name !== 'rename_current_conversation' || Boolean(conversationId);
    });
    return (await this.toolSetBuilder.buildToolSet(permissions, {
      cognitivePolicy: parentAgent.cognitivePolicy,
      toolUseMode: parentAgent.toolUseMode,
      skillUseMode: parentAgent.skillUseMode,
      mcpUseMode: parentAgent.mcpUseMode,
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
        guideContext,
        abortSignal,
        executionContext,
      ),
      currentDepth: depth,
      maxDepth: executionContext?.maxDepth ?? resolveChildExecutionLimits(parentAgent.cognitivePolicy).maxDepth,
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
    guideContext?: import('@/server/lilka/guides/domain/guide.types').ResolvedGuideContext,
    abortSignal?: AbortSignal,
    executionContext?: SubagentExecutionContext,
  ): SubagentDiscoveryContext {
    return {
      depth: depth + 1,
      executeSubagent: async (toolName, args) => {
        if (toolName === 'ask_advisor') {
          const advisorStream = this.advisorExecutor.consultAdvisorStream({
            callerAgent: parentAgent,
            advisorRef: { id: args.advisorId ? String(args.advisorId) : undefined, name: args.advisorName ? String(args.advisorName) : undefined },
            question: String(args.question ?? ''),
            context: args.context !== undefined ? String(args.context) : undefined,
            depth: depth + 1,
            userSettings,
            guideContext,
            abortSignal,
            executionContext,
          });
          let next = await advisorStream.next();
          while (!next.done) next = await advisorStream.next();
          return next.value ?? { text: '' };
        }
        const stream =
          toolName === 'spawn_subagent'
            ? this.executeSubagentStream({
                parentAgent,
                model,
                prompt: String(args.prompt ?? ''),
                systemPrompt: String(args.systemPrompt ?? ''),
                depth: depth + 1,
                userSettings,
                memoryContext,
                sessionContext,
                guideContext,
                abortSignal,
                executionContext,
              })
            : this.executeTeamStream({
                parentAgent,
                model,
                objective: String(args.objective ?? ''),
                suggestedTasks: Array.isArray(args.suggestedTasks) ? args.suggestedTasks.map(String) : [],
                leaderSystemPrompt: String(args.leaderSystemPrompt ?? ''),
                depth: depth + 1,
                userSettings,
                memoryContext,
                sessionContext,
                guideContext,
                abortSignal,
                executionContext,
              });
        return drainSubagentStream(stream as AsyncGenerator<SubagentStreamEvent, SubagentGenerationResult, unknown>);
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
    guideContext?: import('@/server/lilka/guides/domain/guide.types').ResolvedGuideContext,
    abortSignal?: AbortSignal,
    executionContext?: SubagentExecutionContext,
    /**
     * Prior conversation turns to continue from. When provided, the subagent
     * resumes an in-progress conversation (e.g. after an `ask_parent` round-trip)
     * instead of starting fresh from `prompt`. The `prompt` is always appended as
     * the initial user turn; `priorTurns` are appended after it.
     */
    priorTurns?: Array<{ role: 'assistant' | 'user'; content: string }>,
  ) {
    const resolvedCapabilities = await this.agentCapabilityResolver.resolve(parentAgent.id);
    const tools = await this.buildToolsForDepth(
      parentAgent,
      model,
      userSettings,
      depth,
      role,
      resolvedCapabilities,
      memoryContext,
      sessionContext,
      guideContext,
      abortSignal,
      executionContext,
    );

    if (parentAgent.cognitivePolicy) {
      const moduleRef = this.moduleRef;
      if (!moduleRef) throw new CognitiveOperationUnsupportedError('loop', 'child_runtime_unavailable');
      const runtime = moduleRef.get(AiContract, { strict: false });
      if (!runtime) throw new CognitiveOperationUnsupportedError('loop', 'child_runtime_unavailable');
      const child = { ...parentAgent, systemPrompt } as AgentEntity;
      const context = await prepareChildContext(moduleRef, child, prompt, executionContext, abortSignal);
      const turns = [{ role: 'user' as const, content: prompt }, ...(priorTurns ?? [])];
      const latest = turns[turns.length - 1];
      const history = turns
        .slice(0, -1)
        .map((turn) => ({ id: randomUUID(), role: turn.role, content: turn.content, createdAt: new Date(), contextExcluded: false }));
      return {
        fullStream: childRuntimeTextStream(
          runtime.generateStream({
            agent: child,
            model: childRuntimeModel(child, model),
            userSettings,
            parsedPrompt: [{ type: 'text', text: latest.content }],
            history: history as never[],
            memoryContext: context.memoryContext,
            knowledgeContext: context.knowledge.context,
            userProfileId: executionContext?.userProfileId,
            sessionContext,
            guideContext,
            projectId: executionContext?.projectId ?? undefined,
            conversationId: executionContext?.conversationId ?? undefined,
            generationRunId: executionContext?.generationRunId ?? undefined,
            traceId: executionContext?.traceId,
            agentId: child.id,
            abortSignal: this.buildAbortSignal(userSettings.defaultTimeout, abortSignal),
            childExecution: {
              depth,
              maxDepth: executionContext?.maxDepth ?? resolveChildExecutionLimits(parentAgent.cognitivePolicy).maxDepth,
              maxToolSteps: SubagentExecutorAdapter.MAX_TOOL_STEPS,
              role,
              parentAgentId: executionContext?.parentAgentId ?? parentAgent.id,
              childId: executionContext?.childId ?? randomUUID(),
              policySource: 'inherit_snapshot',
              delegation: 'caller',
              ancestorDeniedEngines: executionContext?.ancestorDeniedEngines ?? [],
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
                  guideContext,
                  abortSignal,
                  executionContext,
                ),
            },
          }),
        ),
      };
    }

    const { streamText, stepCountIs } = await loadAiRuntime();
    const systemInstructions = await this.buildSystemPrompt(systemPrompt, parentAgent);
    const skillBlocks: InstructionBlock[] =
      parentAgent.skillUseMode === AgentCapabilityMode.DIRECT
        ? buildDirectSkillInstructionBlocks(resolvedCapabilities.skills, { includeSkillMarkdown: parentAgent.injectSkillMarkdown ?? false }).map((block) => ({
            ...block,
            source: block.source as InstructionBlock['source'],
          }))
        : [];
    const sessionBlock = projectInstructionsInstructionBlock(sessionContext ?? '');
    const instructionBlocks = [
      ...skillBlocks,
      ...memoryInstructionBlocks(memoryContext),
      ...guideInstructionBlocks(guideContext),
      ...(sessionBlock ? [sessionBlock] : []),
    ];
    if (model.provider?.name === 'github-copilot-account') {
      return {
        fullStream: this.githubCopilotStream.stream({
          model: model.name,
          messages: [{ role: 'user', content: prompt }, ...(priorTurns ?? [])],
          systemPrompt: systemInstructions,
          instructionBlocks,
          tools,
          abortSignal,
        }),
      };
    }
    const systemContextMessages = instructionBlocks.map((block) => ({ role: 'system' as const, content: renderInstructionBlock(block) }));
    const mode = resolveSystemMessageMode(model.provider?.name);
    const combinedInstructions = [systemInstructions, ...instructionBlocks.map(renderInstructionBlock)].filter(Boolean).join('\n\n');
    const providerOptions: Record<string, Record<string, string | boolean | number>> = {};
    if (parentAgent?.reasoningEffort != null && model.provider?.name !== ProviderName.APPLE_INTELLIGENCE) {
      providerOptions.openai = { reasoningEffort: parentAgent.reasoningEffort };
      providerOptions.anthropic = { reasoningEffort: parentAgent.reasoningEffort };
    }
    if (mode === 'provider-instructions') providerOptions.openai = { ...(providerOptions.openai ?? {}), instructions: combinedInstructions, store: false };
    return streamText({
      ...applyAiCallSettingsPolicy(model, {
        temperature: parentAgent?.temperature ?? userSettings?.defaultTemperature,
        topP: parentAgent?.topP ?? userSettings?.defaultTopP,
        presencePenalty: parentAgent?.presencePenalty ?? userSettings?.defaultPresencePenalty,
        frequencyPenalty: parentAgent?.frequencyPenalty ?? userSettings?.defaultFrequencyPenalty,
        abortSignal: this.buildAbortSignal(userSettings.defaultTimeout, abortSignal),
      }),
      model: await this.aiPort.getModelInstanceAsync(this.toAiModelConfig(model)),
      ...(Object.keys(providerOptions).length ? { providerOptions } : {}),
      ...(mode === 'provider-instructions' ? {} : { system: mode === 'single' ? combinedInstructions : systemInstructions }),
      messages: [...(mode === 'multiple' ? systemContextMessages : []), { role: 'user' as const, content: prompt }, ...(priorTurns ?? [])],
      tools,
      stopWhen: stepCountIs(SubagentExecutorAdapter.MAX_TOOL_STEPS),
    });
  }

  private toAiModelConfig(model: ModelEntity): AiModelConfig {
    return {
      name: model.name,
      provider: {
        name: model.provider?.name ?? '',
        apiKey: model.provider?.apiKey ?? '',
        baseUrl: model.provider?.baseUrl ?? '',
        authFields: (model.provider?.authFields ?? []) as AiModelConfig['provider']['authFields'],
      },
    };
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
    guideContext?: import('@/server/lilka/guides/domain/guide.types').ResolvedGuideContext;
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
      return yield* this.runLeaderCoordination({ ...params, runId: runId as UUID });
    }

    const priorTurns: Array<{ role: 'assistant' | 'user'; content: string }> = [];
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
        params.guideContext,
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
        params.guideContext,
      );

      aggregatedUsage = LanguageModelUsageHelper.add(aggregatedUsage, generation.usage);
      aggregatedProviderMetadata = aggregatedProviderMetadata ?? generation.providerMetadata;

      if (!generation.pausedForParent) {
        return {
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
        return { text: `Error: ${error}`, usage: aggregatedUsage, providerMetadata: aggregatedProviderMetadata };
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
  private async *runLeaderCoordination(params: {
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
    guideContext?: import('@/server/lilka/guides/domain/guide.types').ResolvedGuideContext;
    abortSignal?: AbortSignal;
    executionContext?: SubagentExecutionContext;
  }): AsyncGenerator<SubagentStreamEvent, SubagentGenerationResult, unknown> {
    const { model, systemPrompt, prompt, parentAgent, userSettings, depth, subagentId, runId } = params;
    const channel = new AsyncEventChannel<SubagentStreamEvent>();

    let aggregatedUsage: DomainLanguageModelUsage | undefined;
    let aggregatedProviderMetadata: DomainProviderMetadata | undefined;
    let leaderText = '';
    let leaderFinishReason: FinishReason | undefined;
    const foldResult = (result: SubagentGenerationResult) => {
      aggregatedUsage = LanguageModelUsageHelper.add(aggregatedUsage, result.usage);
      aggregatedProviderMetadata = aggregatedProviderMetadata ?? result.providerMetadata;
    };

    // Track in-flight workers so we know when they all finished.
    const workerTasks = new Set<Promise<void>>();
    const trackWorker = (task: Promise<void>) => {
      workerTasks.add(task);
      task.finally(() => workerTasks.delete(task));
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
          channel.push({ type: 'subagent-answer', subagentId, depth, questionId: pending.questionId, answer });
          this.dialogueCoordinator?.submitAnswer(pending.questionId, answer);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          this.dialogueCoordinator?.failQuestion(pending.questionId, message);
        }
      }
    })();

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
          params.guideContext,
          params.abortSignal,
          params.executionContext,
        );
        for await (const chunk of stream.fullStream) {
          if (params.abortSignal?.aborted) break;
          if (chunk.type === 'text-delta') {
            leaderText += chunk.text;
            channel.push({ type: 'subagent-text-delta', subagentId, depth, text: chunk.text });
          } else if (chunk.type === 'tool-call' && !('invalid' in chunk && chunk.invalid) && chunk.toolName === 'spawn_subagent') {
            const input = chunk.input as SubagentToolCallArgs;
            channel.push({ type: 'subagent-tool-call', subagentId, depth, toolName: chunk.toolName, args: chunk.input });
            if (!input.prompt || !input.systemPrompt) {
              channel.push({ type: 'subagent-error', subagentId, depth, error: 'spawn_subagent requires prompt and systemPrompt' });
              continue;
            }
            // Launch the worker CONCURRENTLY; do not block the leader stream on it.
            trackWorker(this.driveWorker(input.prompt, input.systemPrompt, depth + 1, channel, foldResult, params));
          } else if (chunk.type === 'tool-call' && !('invalid' in chunk && chunk.invalid) && chunk.toolName === 'submit_result') {
            channel.push({ type: 'subagent-tool-call', subagentId, depth, toolName: chunk.toolName, args: chunk.input });
            leaderText = String((chunk.input as { result?: unknown }).result || '');
            break;
          } else if (chunk.type === 'tool-call') {
            channel.push({ type: 'subagent-tool-call', subagentId, depth, toolName: chunk.toolName, args: chunk.input });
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
        channel.push({ type: 'subagent-error', subagentId, depth, error: message });
      }
    })();

    // ---- Completion watcher ----
    // Close the channel once the leader stream is done AND all workers finished
    // AND the queue is empty. The answer loop is stopped explicitly (it would
    // otherwise wait forever on an empty queue).
    (async () => {
      try {
        await leaderDriver;
        // A worker blocked on `ask_parent` stays in `workerTasks` until answered,
        // so waiting for all worker tasks to settle also drains the queue: each
        // pending question corresponds to a live worker awaiting the answer loop.
        while (workerTasks.size > 0) {
          if (params.abortSignal?.aborted) break;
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
    })();

    try {
      for await (const event of channel) {
        yield event;
      }
    } finally {
      if (params.abortSignal?.aborted) this.dialogueCoordinator?.cancelAll(runId, 'aborted');
    }

    return {
      text: leaderText,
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
      memoryContext?: MemoryContextBundle;
      sessionContext?: string;
      guideContext?: import('@/server/lilka/guides/domain/guide.types').ResolvedGuideContext;
      abortSignal?: AbortSignal;
      executionContext?: SubagentExecutionContext;
    },
  ): Promise<void> {
    if (depth >= (params.executionContext?.maxDepth ?? SubagentExecutorAdapter.MAX_DEPTH)) {
      channel.push({ type: 'subagent-error', subagentId: params.subagentId, depth, error: 'Maximum subagent depth reached' });
      return;
    }
    try {
      const worker = this.executeSubagentStream({
        parentAgent: params.parentAgent,
        model: params.model,
        prompt,
        systemPrompt,
        depth,
        role: 'worker',
        userSettings: params.userSettings,
        memoryContext: params.memoryContext,
        sessionContext: params.sessionContext,
        guideContext: params.guideContext,
        abortSignal: params.abortSignal,
        executionContext: params.executionContext,
      });
      let next = await worker.next();
      while (!next.done) {
        channel.push(next.value);
        next = await worker.next();
      }
      if (next.value) foldResult(next.value);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      channel.push({ type: 'subagent-error', subagentId: params.subagentId, depth, error: message });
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
    pending: { questionId: string; question: string; context?: string; depth: number; subagentId: string },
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
      guideContext?: import('@/server/lilka/guides/domain/guide.types').ResolvedGuideContext;
      abortSignal?: AbortSignal;
      executionContext?: SubagentExecutionContext;
    },
  ): Promise<{ answer: string; result: SubagentGenerationResult }> {
    const priorContext: Array<{ role: 'assistant' | 'user'; content: string }> = [];
    for (const pair of answeredPairs) {
      priorContext.push({ role: 'user', content: `A worker asked: "${pair.question}"` });
      priorContext.push({ role: 'assistant', content: pair.answer });
    }
    const contextSuffix = pending.context ? `\n\nAdditional context from the worker:\n${pending.context}` : '';
    priorContext.push({
      role: 'user',
      content:
        `One of your workers is blocked and asked you this question:\n\n"${pending.question}"${contextSuffix}\n\n` +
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
      params.guideContext,
      params.abortSignal,
      params.executionContext,
      priorContext,
    );

    let answer = '';
    let usage: DomainLanguageModelUsage | undefined;
    let finishReason: FinishReason | undefined;
    let providerMetadata: DomainProviderMetadata | undefined;
    for await (const chunk of stream.fullStream) {
      if (chunk.type === 'text-delta') {
        answer += chunk.text;
      } else if (chunk.type === 'tool-call' && !('invalid' in chunk && chunk.invalid) && chunk.toolName === 'submit_result') {
        // If the leader mistakenly submits a result, treat it as the answer text.
        answer = String((chunk.input as { result?: unknown }).result || answer);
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
    return { answer: finalAnswer, result: { text: finalAnswer, usage, finishReason, providerMetadata } };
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
    const runId = executionContext?.generationRunId ?? undefined;
    if (!this.dialogueCoordinator || !runId) {
      const answer = 'No parent agent is available to answer; proceed using your best judgement.';
      yield { type: 'subagent-answer', subagentId, depth, questionId: pause.questionId, answer };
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
      yield { type: 'subagent-answer', subagentId, depth, questionId: pause.questionId, answer: outcome.answer };
      return outcome.answer;
    }
    const answer =
      outcome.status === 'cancelled'
        ? `The parent could not answer (${outcome.reason ?? 'cancelled'}); proceed using your best judgement or call submit_result.`
        : `The parent failed to answer (${outcome.error}); proceed using your best judgement or call submit_result.`;
    yield { type: 'subagent-answer', subagentId, depth, questionId: pause.questionId, answer };
    return answer;
  }

  private async *processStream(
    result: { fullStream: AsyncIterable<TextStreamPart<ToolSet>> },
    subagentId: string,
    depth: number,
    parentAgent: AgentEntity,
    model: ModelEntity,
    userSettings: UserSettingsEntity,
    abortSignal?: AbortSignal,
    executionContext?: SubagentExecutionContext,
    memoryContext?: MemoryContextBundle,
    sessionContext?: string,
    guideContext?: import('@/server/lilka/guides/domain/guide.types').ResolvedGuideContext,
  ): AsyncGenerator<SubagentStreamEvent, ProcessTurnResult> {
    let accumulatedText = '';
    let usage: DomainLanguageModelUsage | undefined;
    let finishReason: FinishReason | undefined;
    let providerMetadata: DomainProviderMetadata | undefined;

    for await (const chunk of result.fullStream) {
      if (chunk.type === 'text-delta') {
        accumulatedText += chunk.text;
        yield { type: 'subagent-text-delta', subagentId, depth, text: chunk.text };
      } else if (
        chunk.type === 'tool-call' &&
        !('invalid' in chunk && chunk.invalid) &&
        model.provider?.name !== 'github-copilot-account' &&
        chunk.toolName === 'ask_advisor'
      ) {
        const childResult = yield* this.consultAdvisorAsSubagent(
          chunk.input,
          parentAgent,
          subagentId,
          depth,
          userSettings,
          guideContext,
          abortSignal,
          executionContext,
        );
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
          const input = chunk.input as { question?: unknown; context?: unknown };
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
          yield { type: 'subagent-question', subagentId, depth, questionId, question, context };
          // Stop this turn and hand control back to the turn loop, which will
          // fetch the parent's answer and resume with a fresh turn.
          return {
            text: accumulatedText,
            usage,
            finishReason,
            providerMetadata,
            pausedForParent: { questionId, question, context },
          };
        }

        if (chunk.toolName === 'submit_result') {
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
          guideContext,
        );
        accumulatedText += `\n[Subagent result]: ${childResult.text}\n`;
        usage = LanguageModelUsageHelper.add(usage, childResult.usage);
        providerMetadata = providerMetadata ?? childResult.providerMetadata;
      } else if (chunk.type === 'tool-error') {
        yield { type: 'subagent-error', subagentId, depth, error: chunk.error instanceof Error ? chunk.error.message : String(chunk.error) };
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
      return { text: `Error: ${error}`, usage, finishReason, providerMetadata };
    }
    return { text: accumulatedText, usage, finishReason, providerMetadata };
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
    guideContext?: import('@/server/lilka/guides/domain/guide.types').ResolvedGuideContext,
  ): AsyncGenerator<SubagentStreamEvent, SubagentGenerationResult, unknown> {
    const typedArgs = args as SubagentToolCallArgs;

    if (toolName === 'spawn_subagent') {
      if (!typedArgs.prompt || !typedArgs.systemPrompt) {
        yield { type: 'subagent-error', subagentId, depth: currentDepth, error: 'spawn_subagent requires prompt and systemPrompt' };
        return { text: '' };
      }
      return yield* this.executeSubagentStream({
        parentAgent,
        model,
        prompt: typedArgs.prompt,
        systemPrompt: typedArgs.systemPrompt,
        depth: currentDepth + 1,
        role: 'worker',
        userSettings,
        memoryContext,
        sessionContext,
        guideContext,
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
        depth: currentDepth + 1,
        userSettings,
        memoryContext,
        sessionContext,
        guideContext,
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
    guideContext?: import('@/server/lilka/guides/domain/guide.types').ResolvedGuideContext,
    abortSignal?: AbortSignal,
    executionContext?: SubagentExecutionContext,
  ): AsyncGenerator<SubagentStreamEvent, SubagentGenerationResult, unknown> {
    const args = input as { advisorId?: string; advisorName?: string; question?: string; context?: string };
    const advisorStream = this.advisorExecutor.consultAdvisorStream({
      callerAgent: parentAgent,
      advisorRef: { id: args.advisorId, name: args.advisorName },
      question: args.question ?? '',
      context: args.context,
      depth: depth + 1,
      userSettings,
      guideContext,
      abortSignal,
      executionContext,
    });

    let next = await advisorStream.next();
    while (!next.done) {
      const event = next.value;
      if (event.type === 'advisor-text-delta') {
        yield { type: 'subagent-text-delta', subagentId, depth, text: event.text };
      } else if (event.type === 'advisor-tool-call') {
        yield { type: 'subagent-tool-call', subagentId, depth, toolName: event.toolName, args: event.args };
      } else if (event.type === 'advisor-error') {
        yield { type: 'subagent-error', subagentId, depth, error: event.error };
      }
      next = await advisorStream.next();
    }
    const result = next.value ?? { text: '' };
    return { text: result.text, usage: result.usage, finishReason: result.finishReason, providerMetadata: result.providerMetadata };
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
      files: ((skill.files ?? []) as Array<{ path: string }>).map((file) => ({ path: file.path })),
    }));
  }

  private async buildSystemPrompt(systemPrompt: string, parentAgent: AgentEntity): Promise<string> {
    const toolInstructions = parentAgent.toolUseMode === AgentCapabilityMode.DISCOVERY ? await this.progressiveInstructionService.queryToolInstructions() : '';

    const discoverySkillInstructions =
      parentAgent.skillUseMode === AgentCapabilityMode.DISCOVERY ? await this.progressiveInstructionService.querySkillInstructions() : '';
    const skillInstructions = parentAgent.skillUseMode === AgentCapabilityMode.DISCOVERY ? discoverySkillInstructions : '';

    const mcpInstructions = parentAgent.mcpUseMode === AgentCapabilityMode.DISCOVERY ? await this.progressiveInstructionService.queryMcpInstructions() : '';
    return [systemPrompt, toolInstructions, skillInstructions, mcpInstructions].filter(Boolean).join('\n\n');
  }
}
