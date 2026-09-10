import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { FinishReason, LanguageModelUsage, ProviderMetadata, TextStreamPart, ToolSet } from 'ai';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { AgentRepository } from '@/server/lilka/agents/domain/repositories/agent.repository';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import type { SkillWithFiles } from '@/server/lilka/skills/domain/repositories/skill.repository';
import { CONVERSATION_WORKSPACE_TOOL_NAMES } from '@/server/lilka/tools/outbound/tools/lilka/conversation.tools';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { LanguageModelUsageHelper } from '@/server/shared/helpers/language-model-usage.helper';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import { applyAiCallSettingsPolicy } from '@/server/shared/modules/ai/ai-call-settings-policy';
import { loadAiRuntime } from '@/server/shared/modules/ai/ai-runtime';
import type { AiModelConfig } from '@/server/shared/types/ai-provider.type';
import type {
  AdvisorGenerationResult,
  AdvisorStreamEvent,
  AttachedSkillMetadata,
  DomainLanguageModelUsage,
  DomainProviderMetadata,
} from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import { AdvisorExecutorContract, type AdvisorReference, type ConsultAdvisorParams } from '../../domain/contracts/advisor-executor.contract';
import { ProgressiveInstructionContract } from '../../domain/contracts/progressive-instruction.contract';
import type { SubagentExecutionContext } from '../../domain/contracts/subagent-executor.contract';
import { ToolSetBuilderContract } from '../../domain/contracts/tool-set-builder.contract';
import type { ResolvedAgentCapabilities } from '../../domain/services/agent-capability-resolver.service';
import { AgentCapabilityResolverService } from '../../domain/services/agent-capability-resolver.service';
import { buildDirectSkillInstructionBlocks } from '../../domain/services/capability-context.formatter';
import { resolveEffectiveContextWindow } from '../../domain/services/context-window-policy';
import { type InstructionBlock, renderInstructionBlock, resolveSystemMessageMode } from '../../domain/services/instruction-context';
import { GitHubCopilotStreamAdapter } from './github-copilot-stream.adapter';

@Injectable()
export class AdvisorExecutorAdapter implements AdvisorExecutorContract {
  /** Shared with subagent execution: bounds recursive advisor/subagent chains. */
  static readonly MAX_DEPTH = 3;
  static readonly MAX_TOOL_STEPS = 8;

  constructor(
    @InjectPinoLogger(AdvisorExecutorAdapter.name)
    private readonly logger: PinoLogger,
    private readonly aiPort: AiPort,
    private readonly toolSetBuilder: ToolSetBuilderContract,
    private readonly progressiveInstructionService: ProgressiveInstructionContract,
    private readonly agentCapabilityResolver: AgentCapabilityResolverService,
    private readonly agentRepository: AgentRepository,
    private readonly githubCopilotStream: GitHubCopilotStreamAdapter,
  ) {}

  async *consultAdvisorStream(params: ConsultAdvisorParams): AsyncGenerator<AdvisorStreamEvent, AdvisorGenerationResult, unknown> {
    const advisorSessionId = randomUUID();
    const { callerAgent, advisorRef, question, context, depth, userSettings } = params;

    if (depth >= AdvisorExecutorAdapter.MAX_DEPTH) {
      const error = `Maximum advisor/subagent depth (${AdvisorExecutorAdapter.MAX_DEPTH}) reached; cannot consult another advisor.`;
      this.logger.warn(`Advisor consultation blocked at depth ${depth}`);
      yield { type: 'advisor-error', advisorSessionId, depth, error };
      return { text: `Error: ${error}`, error, errorCode: 'ADVISOR_MAX_DEPTH' };
    }

    // Guard: a one-shot consultation needs an actual question.
    if (!question || !question.trim()) {
      const error = 'A non-empty question is required to consult an advisor.';
      yield { type: 'advisor-error', advisorSessionId, depth, error };
      return { text: `Error: ${error}`, error, errorCode: 'ADVISOR_EMPTY_QUESTION' };
    }

    let advisor: AgentEntity;
    try {
      advisor = await this.resolveAdvisor(advisorRef, callerAgent);
    } catch (err) {
      const failure = this.toResolutionFailure(err, advisorRef);
      yield { type: 'advisor-error', advisorSessionId, depth, error: failure.error ?? failure.text };
      return failure;
    }

    // Guard: an agent may not directly consult itself. Deeper cycles (A→B→A) are bounded by MAX_DEPTH.
    if (advisor.id === callerAgent.id) {
      const error = 'An agent cannot consult itself as an advisor.';
      yield { type: 'advisor-error', advisorSessionId, depth, error };
      return { text: `Error: ${error}`, advisorId: advisor.id, advisorName: advisor.name, error, errorCode: 'ADVISOR_SELF_CONSULT' };
    }

    // Guard: enforce the caller's advisor allow-list when configured (non-empty).
    const allowList = callerAgent.advisorAgentIds ?? [];
    if (allowList.length > 0 && !allowList.includes(advisor.id)) {
      const error = `Advisor "${advisor.name}" is not in this agent's advisor allow-list.`;
      yield { type: 'advisor-error', advisorSessionId, depth, error };
      return { text: `Error: ${error}`, advisorId: advisor.id, advisorName: advisor.name, error, errorCode: 'ADVISOR_NOT_ALLOWED' };
    }

    // Guard: the advisor must run on a Lilka model (ACP agents have no model selector).
    const model = this.resolveAdvisorModel(advisor);
    if (!model) {
      const error = `Advisor "${advisor.name}" has no Lilka model configured (ACP-only or unconfigured agents cannot be consulted).`;
      yield { type: 'advisor-error', advisorSessionId, depth, error };
      return { text: `Error: ${error}`, advisorId: advisor.id, advisorName: advisor.name, error, errorCode: 'ADVISOR_NOT_LLM' };
    }

    yield { type: 'advisor-start', advisorSessionId, advisorId: advisor.id, advisorName: advisor.name, depth };
    this.logger.info(`Consulting advisor "${advisor.name}" (${advisor.id}) at depth ${depth} on model ${model.name}`);

    const prompt = this.buildPrompt(question, context);
    const result = await this.startStream(advisor, model, prompt, userSettings, params.abortSignal, params.executionContext);
    const generation = yield* this.processStream(result, advisorSessionId, depth);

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

    yield { type: 'advisor-done', advisorSessionId, depth, result: generation.text };
    return { ...generation, advisorId: advisor.id, advisorName: advisor.name };
  }

  private buildPrompt(question: string, context?: string): string {
    const trimmedContext = context?.trim();
    if (!trimmedContext) return question;
    return `${question}\n\n## Additional context\n${trimmedContext}`;
  }

  private async resolveAdvisor(ref: AdvisorReference, callerAgent: AgentEntity): Promise<AgentEntity> {
    const callerProjectId = callerAgent.scopeProjectId ?? null;
    // An advisor is visible to the caller only when it is global or shares the caller's project.
    const inScope = (advisor: AgentEntity): boolean => !advisor.scopeProjectId || advisor.scopeProjectId === callerProjectId;

    if (ref.id) {
      const advisor = await this.agentRepository.findAgentById(ref.id as UUID);
      if (!inScope(advisor)) {
        throw new AdvisorResolutionError(`Advisor "${advisor.name}" belongs to another project and cannot be consulted from here.`, 'ADVISOR_OUT_OF_SCOPE');
      }
      return advisor;
    }
    const name = ref.name?.trim();
    if (!name) throw new AdvisorResolutionError('An advisorId or advisorName is required to consult an advisor.', 'ADVISOR_NOT_FOUND');
    const agents = await this.agentRepository.findAllAgents();
    const matches = agents.filter((agent) => agent.name.trim().toLowerCase() === name.toLowerCase() && inScope(agent));
    if (matches.length === 0) throw new AdvisorResolutionError(`No advisor named "${name}" is available in this scope.`, 'ADVISOR_NOT_FOUND');
    if (matches.length > 1) throw new AdvisorResolutionError(`Multiple agents are named "${name}"; consult by advisorId instead.`, 'ADVISOR_AMBIGUOUS');
    return matches[0];
  }

  private toResolutionFailure(err: unknown, ref: AdvisorReference): AdvisorGenerationResult {
    if (err instanceof AdvisorResolutionError) {
      return { text: `Error: ${err.message}`, error: err.message, errorCode: err.code };
    }
    const message = ref.id ? `Advisor with id "${ref.id}" was not found.` : `Advisor "${ref.name ?? ''}" could not be resolved.`;
    return { text: `Error: ${message}`, error: message, errorCode: 'ADVISOR_NOT_FOUND' };
  }

  private resolveAdvisorModel(advisor: AgentEntity): ModelEntity | null {
    const fromSequence = (advisor.resolvedExecutionSequence ?? []).find((entry) => entry.type === 'model');
    if (fromSequence?.entity) return fromSequence.entity as ModelEntity;
    return advisor.model ?? null;
  }

  private async startStream(
    advisor: AgentEntity,
    model: ModelEntity,
    prompt: string,
    userSettings: ConsultAdvisorParams['userSettings'],
    abortSignal?: AbortSignal,
    executionContext?: SubagentExecutionContext,
  ) {
    const projectId = executionContext ? (executionContext.projectId ?? undefined) : (advisor.scopeProjectId ?? undefined);
    const resolvedCapabilities = await this.agentCapabilityResolver.resolve(advisor.id, projectId as UUID | undefined);
    const tools = await this.buildAdvisorTools(advisor, resolvedCapabilities, abortSignal, executionContext);

    const { streamText, stepCountIs } = await loadAiRuntime();
    const systemInstructions = await this.buildSystemPrompt(advisor);
    const skillBlocks: InstructionBlock[] =
      advisor.skillUseMode === AgentCapabilityMode.DIRECT
        ? buildDirectSkillInstructionBlocks(resolvedCapabilities.skills).map((block) => ({ ...block, source: block.source as InstructionBlock['source'] }))
        : [];
    const instructionBlocks = [...skillBlocks];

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
    if (advisor.reasoningEffort != null && model.provider?.name !== ProviderName.APPLE_INTELLIGENCE) {
      providerOptions.openai = { reasoningEffort: advisor.reasoningEffort };
      providerOptions.anthropic = { reasoningEffort: advisor.reasoningEffort };
    }
    if (mode === 'provider-instructions') providerOptions.openai = { ...(providerOptions.openai ?? {}), instructions: combinedInstructions, store: false };

    return streamText({
      ...applyAiCallSettingsPolicy(model, {
        temperature: advisor.temperature ?? userSettings?.defaultTemperature,
        topP: advisor.topP ?? userSettings?.defaultTopP,
        presencePenalty: advisor.presencePenalty ?? userSettings?.defaultPresencePenalty,
        frequencyPenalty: advisor.frequencyPenalty ?? userSettings?.defaultFrequencyPenalty,
        abortSignal: this.buildAbortSignal(userSettings.defaultTimeout, abortSignal),
      }),
      model: await this.aiPort.getModelInstanceAsync(this.toAiModelConfig(model)),
      ...(Object.keys(providerOptions).length ? { providerOptions } : {}),
      ...(mode === 'provider-instructions' ? {} : { system: mode === 'single' ? combinedInstructions : systemInstructions }),
      messages: [...(mode === 'multiple' ? systemContextMessages : []), { role: 'user' as const, content: prompt }],
      tools,
      stopWhen: stepCountIs(AdvisorExecutorAdapter.MAX_TOOL_STEPS),
    });
  }

  private async buildAdvisorTools(
    advisor: AgentEntity,
    resolvedCapabilities: ResolvedAgentCapabilities,
    abortSignal?: AbortSignal,
    executionContext?: SubagentExecutionContext,
  ): Promise<ToolSet> {
    const projectId = executionContext ? (executionContext.projectId ?? undefined) : (advisor.scopeProjectId ?? undefined);
    const conversationId = executionContext?.conversationId ?? undefined;
    // Conversation-scoped tools require an active project/conversation; drop them otherwise.
    const permissions = resolvedCapabilities.toolPermissions.filter((permission) => {
      const name = permission.tool?.name;
      if (!projectId && name && (CONVERSATION_WORKSPACE_TOOL_NAMES as readonly string[]).includes(name)) return false;
      return name !== 'rename_current_conversation' || Boolean(conversationId);
    });
    return (await this.toolSetBuilder.buildToolSet(permissions, {
      toolUseMode: advisor.toolUseMode,
      skillUseMode: advisor.skillUseMode,
      mcpUseMode: advisor.mcpUseMode,
      toolExecutionMode: advisor.toolExecutionMode ?? ToolExecutionMode.SYNC,
      skillRefs: this.getSkillRefs(resolvedCapabilities.skills),
      attachedSkills: this.getAttachedSkills(resolvedCapabilities.skills),
      // The advisor is a leaf: it may use its own tools/skills/MCPs to answer, but it
      // cannot spawn subagents or consult further advisors. This keeps consultation
      // one-shot and avoids advisor→advisor chains that were never executed end-to-end.
      subagentToolNames: [],
      projectId,
      conversationId,
      abortSignal,
    })) as ToolSet;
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
    advisorSessionId: string,
    depth: number,
  ): AsyncGenerator<AdvisorStreamEvent, AdvisorGenerationResult> {
    let accumulatedText = '';
    let usage: DomainLanguageModelUsage | undefined;
    let finishReason: FinishReason | undefined;
    let providerMetadata: DomainProviderMetadata | undefined;

    for await (const chunk of result.fullStream) {
      if (chunk.type === 'text-delta') {
        accumulatedText += chunk.text;
        yield { type: 'advisor-text-delta', advisorSessionId, depth, text: chunk.text };
      } else if (chunk.type === 'tool-call') {
        yield { type: 'advisor-tool-call', advisorSessionId, depth, toolName: chunk.toolName, args: chunk.input };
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
      const error = `Advisor stopped after tool calls without a final answer (maximum ${AdvisorExecutorAdapter.MAX_TOOL_STEPS} tool steps).`;
      yield { type: 'advisor-error', advisorSessionId, depth, error };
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

  private async buildSystemPrompt(advisor: AgentEntity): Promise<string> {
    const base = advisor.systemPrompt ?? '';
    const advisoryFraming =
      'You are being consulted as an advisor by another agent for a single, one-shot question. ' +
      'Answer directly and completely in this one turn, using your expertise and any granted tools. There will be no follow-up turn.';
    const toolInstructions = advisor.toolUseMode === AgentCapabilityMode.DISCOVERY ? await this.progressiveInstructionService.queryToolInstructions() : '';
    const skillInstructions = advisor.skillUseMode === AgentCapabilityMode.DISCOVERY ? await this.progressiveInstructionService.querySkillInstructions() : '';
    const mcpInstructions = advisor.mcpUseMode === AgentCapabilityMode.DISCOVERY ? await this.progressiveInstructionService.queryMcpInstructions() : '';
    return [base, advisoryFraming, toolInstructions, skillInstructions, mcpInstructions].filter(Boolean).join('\n\n');
  }
}

class AdvisorResolutionError extends Error {
  constructor(
    message: string,
    readonly code: NonNullable<AdvisorGenerationResult['errorCode']>,
  ) {
    super(message);
    this.name = 'AdvisorResolutionError';
  }
}
