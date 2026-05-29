import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { type FinishReason, type LanguageModelUsage, type ProviderMetadata, stepCountIs, streamText, type ToolSet } from 'ai';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import type { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { LanguageModelUsageHelper } from '@/server/shared/helpers/language-model-usage.helper';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import type { AiModelConfig } from '@/server/shared/types/ai-provider.type';
import type {
  DomainLanguageModelUsage,
  DomainProviderMetadata,
  SubagentGenerationResult,
  SubagentStreamEvent,
} from '@/server/shared/types/message-generation.type';
import { SUBAGENT_TOOL_NAMES } from '@/server/shared/types/message-generation.type';
import { ProgressiveInstructionContract } from '../../domain/contracts/progressive-instruction.contract';
import { SubagentExecutorContract } from '../../domain/contracts/subagent-executor.contract';
import { ToolSetBuilderContract } from '../../domain/contracts/tool-set-builder.contract';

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
  private readonly maxSkillContextChars = 5000;

  constructor(
    @InjectPinoLogger(SubagentExecutorAdapter.name)
    private readonly logger: PinoLogger,
    private readonly aiPort: AiPort,
    private readonly toolSetBuilder: ToolSetBuilderContract,
    private readonly progressiveInstructionService: ProgressiveInstructionContract,
  ) {}

  async *executeSubagentStream(params: {
    parentAgent: AgentEntity;
    model: ModelEntity;
    prompt: string;
    systemPrompt: string;
    depth: number;
    userSettings: UserSettingsEntity;
    abortSignal?: AbortSignal;
  }): AsyncGenerator<SubagentStreamEvent, SubagentGenerationResult, unknown> {
    const { parentAgent, model, prompt, systemPrompt, depth, userSettings } = params;
    const subagentId = randomUUID();

    if (depth >= SubagentExecutorAdapter.MAX_DEPTH) {
      this.logger.warn(`Max depth reached: ${depth} for subagent ${subagentId}`);
      yield { type: 'subagent-error', subagentId, depth, error: 'Maximum subagent depth reached' };
      return { text: 'Error: Maximum subagent depth reached' };
    }

    this.logger.info(`Starting subagent ${subagentId} at depth ${depth}`);
    yield { type: 'subagent-start', subagentId, depth, role: systemPrompt };

    const result = await this.startStream(model, systemPrompt, prompt, parentAgent, userSettings, depth, params.abortSignal);
    const generation = yield* this.processStream(result, subagentId, depth, parentAgent, model, userSettings, params.abortSignal);

    yield { type: 'subagent-done', subagentId, depth, result: generation.text };
    return generation;
  }

  async *executeTeamStream(params: {
    parentAgent: AgentEntity;
    model: ModelEntity;
    objective: string;
    suggestedTasks: string[];
    leaderSystemPrompt: string;
    depth: number;
    userSettings: UserSettingsEntity;
    abortSignal?: AbortSignal;
  }): AsyncGenerator<SubagentStreamEvent, SubagentGenerationResult, unknown> {
    const { parentAgent, model, objective, suggestedTasks, leaderSystemPrompt, depth, userSettings, abortSignal } = params;
    const tasksFormatted = suggestedTasks.map((t, i) => `${i + 1}. ${t}`).join('\n');
    const prompt = `## Objective\n${objective}\n\n## Suggested Tasks\n${tasksFormatted}`;

    return yield* this.executeSubagentStream({
      parentAgent,
      model,
      prompt,
      systemPrompt: leaderSystemPrompt,
      depth,
      userSettings,
      abortSignal,
    });
  }

  private async buildToolsForDepth(parentAgent: AgentEntity, depth: number, abortSignal?: AbortSignal): Promise<ToolSet> {
    const permissions = parentAgent.toolCallPermissions ?? [];
    return (await this.toolSetBuilder.buildToolSet(permissions, {
      toolUseMode: parentAgent.toolUseMode,
      skillUseMode: parentAgent.skillUseMode,
      skillRefs: this.getSkillRefs(parentAgent),
      currentDepth: depth,
      maxDepth: SubagentExecutorAdapter.MAX_DEPTH,
      subagentToolNames: [...SUBAGENT_TOOL_NAMES],
      abortSignal,
    })) as ToolSet;
  }

  private async startStream(
    model: ModelEntity,
    systemPrompt: string,
    prompt: string,
    parentAgent: AgentEntity,
    userSettings: UserSettingsEntity,
    depth: number,
    abortSignal?: AbortSignal,
  ) {
    const tools = await this.buildToolsForDepth(parentAgent, depth, abortSignal);

    return streamText({
      temperature: parentAgent?.temperature ?? userSettings?.defaultTemperature,
      maxOutputTokens: parentAgent?.maxTokens ?? userSettings?.defaultMaxTokens,
      topP: parentAgent?.topP ?? userSettings?.defaultTopP,
      presencePenalty: parentAgent?.presencePenalty ?? userSettings?.defaultPresencePenalty,
      frequencyPenalty: parentAgent?.frequencyPenalty ?? userSettings?.defaultFrequencyPenalty,
      abortSignal: this.buildAbortSignal(userSettings.defaultTimeout, abortSignal),
      model: this.aiPort.getModelInstance(this.toAiModelConfig(model)),
      ...(parentAgent?.reasoningEffort != null
        ? {
            providerOptions: {
              openai: { reasoningEffort: parentAgent.reasoningEffort },
              anthropic: { reasoningEffort: parentAgent.reasoningEffort },
            },
          }
        : {}),
      system: await this.buildSystemPrompt(systemPrompt, parentAgent),
      messages: [{ role: 'user', content: prompt }],
      tools,
      stopWhen: stepCountIs(Object.keys(tools).length > 0 ? 25 : 1),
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
    result: ReturnType<typeof streamText>,
    subagentId: string,
    depth: number,
    parentAgent: AgentEntity,
    model: ModelEntity,
    userSettings: UserSettingsEntity,
    abortSignal?: AbortSignal,
  ): AsyncGenerator<SubagentStreamEvent, SubagentGenerationResult> {
    let accumulatedText = '';
    let usage: DomainLanguageModelUsage | undefined;
    let finishReason: FinishReason | undefined;
    let providerMetadata: DomainProviderMetadata | undefined;

    for await (const chunk of result.fullStream) {
      if (chunk.type === 'text-delta') {
        accumulatedText += chunk.text;
        yield { type: 'subagent-text-delta', subagentId, depth, text: chunk.text };
      } else if (chunk.type === 'tool-call' && (SUBAGENT_TOOL_NAMES as readonly string[]).includes(chunk.toolName)) {
        const childResult = yield* this.handleSubagentToolCall(chunk.toolName, chunk.input, parentAgent, model, userSettings, subagentId, depth, abortSignal);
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
        userSettings,
        abortSignal,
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
        abortSignal,
      });
    }

    return { text: '' };
  }

  private buildAbortSignal(timeoutMs?: number, abortSignal?: AbortSignal): AbortSignal | undefined {
    const signals: AbortSignal[] = [];
    if (timeoutMs && timeoutMs > 0) signals.push(AbortSignal.timeout(timeoutMs));
    if (abortSignal) signals.push(abortSignal);
    if (signals.length === 0) return undefined;
    if (signals.length === 1) return signals[0];
    return AbortSignal.any(signals);
  }

  private getSkillRefs(parentAgent: AgentEntity): string[] {
    return (parentAgent.skills ?? []).flatMap((skill) => [skill.id, skill.name]).filter(Boolean);
  }

  private async buildSystemPrompt(systemPrompt: string, parentAgent: AgentEntity): Promise<string> {
    return [systemPrompt, this.formatDirectSkillContext(parentAgent), await this.formatProgressiveInstructions(parentAgent)].filter(Boolean).join('\n\n');
  }

  private async formatProgressiveInstructions(parentAgent: AgentEntity): Promise<string> {
    return [
      parentAgent.toolUseMode === AgentCapabilityMode.PROGRESSIVE ? await this.progressiveInstructionService.queryToolInstructions() : '',
      parentAgent.skillUseMode === AgentCapabilityMode.PROGRESSIVE ? await this.progressiveInstructionService.querySkillInstructions() : '',
    ]
      .filter(Boolean)
      .join('\n\n');
  }

  private formatDirectSkillContext(parentAgent: AgentEntity): string {
    if (parentAgent.skillUseMode !== AgentCapabilityMode.DIRECT || !parentAgent.skills?.length) return '';
    const blocks = parentAgent.skills.map((skill) => {
      const file = skill.files?.find((item) => item.path.split('/').at(-1)?.toLowerCase() === 'skill.md');
      const content = file?.content ?? skill.promptTemplate ?? skill.description;
      return [`## ${skill.name}`, skill.description, this.truncate(content)].filter(Boolean).join('\n\n');
    });
    return ['Skills diretas disponíveis neste agente:', ...blocks].join('\n\n');
  }

  private truncate(content: string): string {
    if (content.length <= this.maxSkillContextChars) return content;
    return `${content.slice(0, this.maxSkillContextChars)}\n\n[conteúdo truncado em ${this.maxSkillContextChars} caracteres]`;
  }
}
