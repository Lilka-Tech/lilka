import { randomUUID } from 'node:crypto';
import { Injectable, Optional } from '@nestjs/common';
import type { FinishReason, LanguageModelUsage, ProviderMetadata, TextStreamPart, ToolSet } from 'ai';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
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
import type { AiModelConfig } from '@/server/shared/types/ai-provider.type';
import type {
  AttachedSkillMetadata,
  DomainLanguageModelUsage,
  DomainProviderMetadata,
  SubagentDiscoveryContext,
  SubagentGenerationResult,
  SubagentStreamEvent,
} from '@/server/shared/types/message-generation.type';
import { SUBAGENT_TOOL_NAMES } from '@/server/shared/types/message-generation.type';
import { AdvisorExecutorContract } from '../../domain/contracts/advisor-executor.contract';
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
import { drainSubagentStream } from '../../domain/services/subagent-discovery.helper';
import { GitHubCopilotStreamAdapter } from './github-copilot-stream.adapter';

type SubagentToolCallArgs = {
  prompt?: string;
  systemPrompt?: string;
  objective?: string;
  suggestedTasks?: string[];
  leaderSystemPrompt?: string;
};

@Injectable()
export class SubagentExecutorAdapter implements SubagentExecutorContract {
  static readonly MAX_DEPTH = 3;
  static readonly MAX_TOOL_STEPS = 8;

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
  ) {}

  async *executeSubagentStream(params: {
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
    const { parentAgent, model, prompt, systemPrompt, depth, role = 'worker', userSettings, memoryContext, sessionContext, guideContext } = params;
    const subagentId = randomUUID();

    if (depth >= SubagentExecutorAdapter.MAX_DEPTH) {
      this.logger.warn(`Max depth reached: ${depth} for subagent ${subagentId}`);
      yield { type: 'subagent-error', subagentId, depth, error: 'Maximum subagent depth reached' };
      return { text: 'Error: Maximum subagent depth reached' };
    }

    this.logger.info(`Starting subagent ${subagentId} at depth ${depth}`);
    this.emitSubagentHook('SubagentStart', params.executionContext, role);
    yield { type: 'subagent-start', subagentId, depth, role: systemPrompt };

    try {
      const result = await this.startStream(
        model,
        systemPrompt,
        prompt,
        parentAgent,
        userSettings,
        depth,
        role,
        memoryContext,
        sessionContext,
        guideContext,
        params.abortSignal,
        params.executionContext,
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
        memoryContext,
        sessionContext,
        guideContext,
      );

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
      maxDepth: SubagentExecutorAdapter.MAX_DEPTH,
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
          messages: [{ role: 'user', content: prompt }],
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
      messages: [...(mode === 'multiple' ? systemContextMessages : []), { role: 'user' as const, content: prompt }],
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
  ): AsyncGenerator<SubagentStreamEvent, SubagentGenerationResult> {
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
