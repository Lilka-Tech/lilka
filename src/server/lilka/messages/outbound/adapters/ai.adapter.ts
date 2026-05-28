import { Injectable } from '@nestjs/common';
import { type CallSettings, type FinishReason, type LanguageModelUsage, type ModelMessage, type ProviderMetadata, stepCountIs, streamText, type TextStreamPart, type ToolSet } from 'ai';
import { PinoLogger } from 'nestjs-pino';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import type { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import type { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { LanguageModelUsageHelper } from '@/server/shared/helpers/language-model-usage.helper';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import type { AiModelConfig } from '@/server/shared/types/ai-provider.type';
import {
  type AssistantGenerationResult,
  type DomainLanguageModelUsage,
  type DomainProviderMetadata,
  type MessageStreamChunk,
  type ParsedUserPrompt,
  type StoredStreamPart,
  type SubagentGenerationResult,
  SUBAGENT_TOOL_NAMES,
  type WorkspaceContext,
} from '@/server/shared/types/message-generation.type';
import { AiContract } from '../../domain/contracts/ai.contract';
import { ProgressiveInstructionContract } from '../../domain/contracts/progressive-instruction.contract';
import { SubagentExecutorContract } from '../../domain/contracts/subagent-executor.contract';
import { ToolSetBuilderContract } from '../../domain/contracts/tool-set-builder.contract';
import { MessageEntity } from '../../domain/entities/message.entity';

interface GenerateStreamParams {
  agent: AgentEntity;
  userSettings: UserSettingsEntity;
  parsedPrompt: ParsedUserPrompt[];
  history: MessageEntity[];
  model: ModelEntity;
  context?: WorkspaceContext;
  taskId?: string;
  abortSignal?: AbortSignal;
}

type ParsedFilePrompt = Extract<ParsedUserPrompt, { type: 'file' }>;

type ReasoningProviderOptions = {
  providerOptions: {
    openrouter: {
      reasoning: {
        // biome-ignore lint/style/useNamingConvention: OpenRouter expects this provider option name.
        max_tokens: number;
      };
    };
  };
};

type StreamState = {
  accumulatedText: string;
  streamParts: StoredStreamPart[];
  usage?: DomainLanguageModelUsage;
  finishReason?: string;
  providerMetadata?: DomainProviderMetadata;
};

@Injectable()
export class AiAdapter implements AiContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly aiPort: AiPort,
    private readonly toolSetBuilderContract: ToolSetBuilderContract,
    private readonly subagentExecutor: SubagentExecutorContract,
    private readonly progressiveInstructionService: ProgressiveInstructionContract,
  ) {}

  async *generateStream(params: GenerateStreamParams): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
    this.logger.info(`taskId=${params.taskId ?? '<none>'} agent=${params.agent.name} model=${params.model.name}`);
    const { agent, userSettings, parsedPrompt, history, model } = params;

    const settings = this.toCallSettings(agent, userSettings, params.abortSignal);
    const message = this.toModelMessages(parsedPrompt, history);
    const toolCallPermissions = this.getToolCallPermissions(agent);
    const tools = (await this.toolSetBuilderContract.buildToolSet(toolCallPermissions, {
      toolUseMode: agent.toolUseMode,
      skillUseMode: agent.skillUseMode,
      skillRefs: this.getSkillRefs(agent),
      subagentToolNames: [...SUBAGENT_TOOL_NAMES],
      abortSignal: params.abortSignal,
    })) as ToolSet;

    const result = await this.buildStreamResult(agent, settings, message, model, tools, params.context);
    this.logger.info(`[stream:start] agent="${agent.name}" model="${model.name}" tools=[${Object.keys(tools).join(', ')}]`);

    const state: StreamState = { accumulatedText: '', streamParts: [] };
    yield* this.processStream(agent, model, params.userSettings, result, state, params.abortSignal);
    yield* this.tryFallbackText(result, state);
    this.emitEmptyResponseWarning(agent, state);

    this.logger.info('completed');
    return {
      text: state.accumulatedText,
      streamParts: state.streamParts,
      usage: state.usage,
      finishReason: state.finishReason,
      providerMetadata: state.providerMetadata,
    };
  }

  async generateConversationTitle(params: {
    agent: AgentEntity;
    userSettings: UserSettingsEntity;
    model: ModelEntity;
    userPrompt: string;
    abortSignal?: AbortSignal;
  }): Promise<string> {
    this.logger.info(`input=${JSON.stringify({ agentId: params.agent.id, promptLength: params.userPrompt.length })}`);
    const result = streamText({
      temperature: 0.2,
      maxOutputTokens: 32,
      abortSignal: this.buildAbortSignal(params.userSettings.defaultTimeout, params.abortSignal),
      model: this.aiPort.getModelInstance(this.toAiModelConfig(params.model)),
      system: 'Crie um titulo curto e direto para esta conversa. Responda apenas o titulo, sem aspas, sem pontuação extra.',
      messages: [{ role: 'user', content: params.userPrompt }],
      stopWhen: stepCountIs(1),
    });
    const title = this.sanitizeTitle(await result.text);
    this.logger.info(`completed=${JSON.stringify({ titleLength: title.length })}`);
    return title;
  }

  private async *processStream(
    agent: AgentEntity,
    model: ModelEntity,
    userSettings: UserSettingsEntity,
    result: ReturnType<typeof streamText>,
    state: StreamState,
    abortSignal?: AbortSignal,
  ): AsyncGenerator<MessageStreamChunk> {
    for await (const chunk of result.fullStream) {
      this.logChunk(chunk);
      this.captureChunk(chunk, state);

      if (chunk.type === 'tool-call' && (SUBAGENT_TOOL_NAMES as readonly string[]).includes(chunk.toolName)) {
        const subagentResult = yield* this.handleSubagentToolCall(chunk.toolName, chunk.input, agent, model, userSettings, abortSignal);
        state.accumulatedText += `\n[Subagent result]: ${subagentResult.text}\n`;
        state.usage = LanguageModelUsageHelper.add(state.usage, subagentResult.usage);
        state.providerMetadata = state.providerMetadata ?? subagentResult.providerMetadata;
        continue;
      }

      yield this.normalizeChunk(chunk);
    }
  }

  private normalizeChunk(chunk: TextStreamPart<ToolSet>): MessageStreamChunk {
    if (chunk.type === 'text-delta') return { type: 'text-delta', text: chunk.text };
    if (chunk.type === 'reasoning-delta') return { type: 'reasoning-delta', text: chunk.text };
    if (chunk.type === 'tool-call') return { type: 'tool-call', toolCallId: chunk.toolCallId, toolName: chunk.toolName, input: chunk.input };
    if (chunk.type === 'tool-result') return { type: 'tool-result', toolCallId: chunk.toolCallId, toolName: chunk.toolName, output: chunk.output };
    if (chunk.type === 'tool-error') return { type: 'tool-error', toolCallId: chunk.toolCallId, toolName: chunk.toolName, error: chunk.error };
    if (chunk.type === 'finish') {
      return {
        type: 'finish',
        finishReason: chunk.finishReason,
        totalUsage: this.toDomainUsage(chunk.totalUsage),
        providerMetadata: this.toDomainProviderMetadata((chunk as { providerMetadata?: ProviderMetadata }).providerMetadata),
      };
    }
    if (chunk.type === 'finish-step') {
      return {
        type: 'finish-step',
        finishReason: chunk.finishReason,
        usage: this.toDomainUsage(chunk.usage),
        providerMetadata: this.toDomainProviderMetadata(chunk.providerMetadata),
      };
    }
    if (chunk.type === 'error') return { type: 'error', error: chunk.error };
    return { type: 'stream-event', eventType: chunk.type };
  }

  private captureChunk(chunk: TextStreamPart<ToolSet>, state: StreamState): void {
    state.streamParts.push(this.toStoredStreamPart(chunk));
    if (chunk.type === 'text-delta') {
      state.accumulatedText += chunk.text;
      return;
    }
    if (chunk.type === 'finish') {
      state.usage = LanguageModelUsageHelper.add(state.usage, this.toDomainUsage(chunk.totalUsage));
      state.finishReason = chunk.finishReason;
      state.providerMetadata = state.providerMetadata ?? this.toDomainProviderMetadata((chunk as { providerMetadata?: ProviderMetadata }).providerMetadata);
      return;
    }
    if (chunk.type === 'finish-step') {
      state.finishReason = state.finishReason ?? chunk.finishReason;
      state.providerMetadata = state.providerMetadata ?? this.toDomainProviderMetadata(chunk.providerMetadata);
    }
  }

  private async *handleSubagentToolCall(
    toolName: string,
    input: unknown,
    agent: AgentEntity,
    model: ModelEntity,
    userSettings: UserSettingsEntity,
    abortSignal?: AbortSignal,
  ): AsyncGenerator<MessageStreamChunk, SubagentGenerationResult, unknown> {
    const args = input as {
      prompt?: string;
      systemPrompt?: string;
      objective?: string;
      suggestedTasks?: string[];
      leaderSystemPrompt?: string;
    };

    const stream =
      toolName === 'spawn_subagent'
        ? this.subagentExecutor.executeSubagentStream({
            parentAgent: agent,
            model,
            prompt: args.prompt ?? '',
            systemPrompt: args.systemPrompt ?? '',
            depth: 1,
            userSettings,
            abortSignal,
          })
        : this.subagentExecutor.executeTeamStream({
            parentAgent: agent,
            model,
            objective: args.objective ?? '',
            suggestedTasks: args.suggestedTasks ?? [],
            leaderSystemPrompt: args.leaderSystemPrompt ?? '',
            depth: 1,
            userSettings,
            abortSignal,
          });

    return yield* stream;
  }

  private async buildStreamResult(
    agent: AgentEntity,
    settings: CallSettings,
    message: ModelMessage[],
    model: ModelEntity,
    tools: ToolSet,
    context?: WorkspaceContext,
  ) {
    const systemPrompt = [agent.systemPrompt || '', await this.formatProgressiveInstructions(agent), this.formatWorkspaceContext(context)]
      .filter(Boolean)
      .join('\n\n');
    return streamText({
      ...settings,
      model: this.aiPort.getModelInstance(this.toAiModelConfig(model)),
      ...this.buildProviderOptions(model),
      ...(systemPrompt ? { system: systemPrompt } : {}),
      messages: message,
      tools,
      stopWhen: stepCountIs(Object.keys(tools).length > 0 ? 25 : 1),
    });
  }

  private buildProviderOptions(model: ModelEntity): ReasoningProviderOptions | Record<string, never> {
    const providerName = model.provider?.name?.toLowerCase();
    if (providerName !== 'openrouter' || !this.isReasoningModel(model.name)) return {};

    return {
      providerOptions: {
        openrouter: {
          reasoning: {
            // biome-ignore lint/style/useNamingConvention: OpenRouter expects this provider option name.
            max_tokens: 256,
          },
        },
      },
    };
  }

  private getToolCallPermissions(agent: AgentEntity): ToolCallPermissionEntity[] {
    return agent.toolCallPermissions ?? [];
  }

  private getSkillRefs(agent: AgentEntity): string[] {
    return (agent.skills ?? []).flatMap((skill) => [skill.id, skill.name]).filter(Boolean);
  }

  private toCallSettings(agent: AgentEntity | undefined, userSettings: UserSettingsEntity, abortSignal?: AbortSignal): CallSettings {
    return {
      temperature: agent?.temperature ?? userSettings.defaultTemperature,
      maxOutputTokens: agent?.maxTokens ?? userSettings.defaultMaxTokens,
      topP: agent?.topP ?? userSettings.defaultTopP,
      presencePenalty: agent?.presencePenalty ?? userSettings.defaultPresencePenalty,
      frequencyPenalty: agent?.frequencyPenalty ?? userSettings.defaultFrequencyPenalty,
      abortSignal: this.buildAbortSignal(userSettings.defaultTimeout, abortSignal),
    };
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

  private buildAbortSignal(timeoutMs?: number, abortSignal?: AbortSignal): AbortSignal | undefined {
    const signals: AbortSignal[] = [];
    if (timeoutMs && timeoutMs > 0) signals.push(AbortSignal.timeout(timeoutMs));
    if (abortSignal) signals.push(abortSignal);
    if (signals.length === 0) return undefined;
    if (signals.length === 1) return signals[0];
    return AbortSignal.any(signals);
  }

  private toModelMessages(currentPrompt: ParsedUserPrompt[], history: MessageEntity[]): ModelMessage[] {
    const historyMessages = history.flatMap((msg) => {
      if (msg.input && msg.output) {
        return [
          { role: 'user', content: msg.input },
          { role: 'assistant', content: msg.output },
        ] as ModelMessage[];
      }

      const content = Array.isArray(msg.content)
        ? msg.content.map((part) => {
            if (part.type === 'file') {
              return { type: 'text', text: this.formatFileAsText(part as ParsedFilePrompt, true) };
            }
            if (part.type === 'text' && typeof part.text === 'string') return { type: 'text', text: part.text };
            return part;
          })
        : msg.content;

      return [
        {
          role: msg.role === 'tool' ? 'assistant' : msg.role,
          content: content as string | ModelMessage['content'],
          ...(msg.providerOptions ? { providerOptions: msg.providerOptions } : {}),
        } as ModelMessage,
      ];
    });

    const currentMessage = {
      role: 'user',
      content: currentPrompt.map((part) => {
        if (part.type === 'text') return { type: 'text', text: part.text };
        if (part.delivery === 'native' && part.dataUrl) {
          if (part.mediaType.startsWith('image/')) return { type: 'image', image: part.dataUrl, mediaType: part.mediaType };
          return { type: 'file', data: part.dataUrl, mediaType: part.mediaType, filename: part.name };
        }
        return { type: 'text', text: this.formatFileAsText(part) };
      }),
    } as ModelMessage;

    return [...historyMessages, currentMessage];
  }

  private truncateHistoryText(text: string, limit = 2000): string {
    if (text.length <= limit) return text;
    return `${text.slice(0, limit)}\n\n[Texto truncado no histórico]`;
  }

  private formatFileAsText(part: ParsedFilePrompt, truncatePreview = false): string {
    const label = part.name ? `Arquivo: ${part.name}` : 'Arquivo anexado';
    const path = part.path ? `\nPath: ${part.path}` : '';
    const size = typeof part.size === 'number' ? `\nTamanho: ${part.size} bytes` : '';
    const preview = part.textPreview
      ? `\n\n${truncatePreview ? this.truncateHistoryText(part.textPreview) : part.textPreview}`
      : part.url
        ? `\n${part.url}`
        : '';
    return `${label}${path}\nMIME: ${part.mediaType}${size}${preview}`;
  }

  private isReasoningModel(modelName: string): boolean {
    return /(thinking|reasoning|deepseek-r1|qwen3|gpt-5|sonar-reasoning|kimi-k2)/i.test(modelName);
  }

  private async *tryFallbackText(result: ReturnType<typeof streamText>, state: StreamState): AsyncGenerator<MessageStreamChunk> {
    if (state.accumulatedText) return;

    try {
      const finalText = await result.text;
      if (!finalText) return;
      state.accumulatedText = finalText;
      const chunk = { type: 'text-delta', id: 'fallback', text: finalText } as TextStreamPart<ToolSet>;
      state.streamParts.push(this.toStoredStreamPart(chunk));
      yield this.normalizeChunk(chunk);
      this.logger.info(`[stream:fallback] used result.text, length=${finalText.length}`);
    } catch (err) {
      this.logger.warn('AI fallback text retrieval failed', err);
    }
  }

  private emitEmptyResponseWarning(agent: AgentEntity, state: StreamState): void {
    if (!state.accumulatedText) {
      this.logger.warn(`[stream:empty] agent="${agent.name}" returned empty response`);
    }
  }

  private formatWorkspaceContext(context?: WorkspaceContext): string {
    if (!context?.currentPath) return '';
    return `\n\nContexto do workspace:\n- Diretório atual do usuário: ${context.currentPath}`;
  }

  private async formatProgressiveInstructions(agent: AgentEntity): Promise<string> {
    return [
      agent.toolUseMode === AgentCapabilityMode.PROGRESSIVE ? await this.progressiveInstructionService.queryToolInstructions() : '',
      agent.skillUseMode === AgentCapabilityMode.PROGRESSIVE ? await this.progressiveInstructionService.querySkillInstructions() : '',
    ]
      .filter(Boolean)
      .join('\n\n');
  }

  private sanitizeTitle(title: string): string {
    const normalized = title.replace(/^["'“”]+|["'“”]+$/g, '').replace(/\s+/g, ' ').trim();
    return normalized.length > 80 ? normalized.slice(0, 80).trim() : normalized;
  }

  private toStoredStreamPart(chunk: TextStreamPart<ToolSet>): StoredStreamPart {
    const value = chunk as unknown;
    return value && typeof value === 'object' && typeof (value as { type?: unknown }).type === 'string'
      ? ({ ...(value as Record<string, unknown>) } as StoredStreamPart)
      : { type: 'unknown', value };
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

  private toDomainProviderMetadata(metadata?: ProviderMetadata): DomainProviderMetadata | undefined {
    return metadata ? ({ ...metadata } as DomainProviderMetadata) : undefined;
  }

  private logChunk(chunk: TextStreamPart<ToolSet>): void {
    switch (chunk.type) {
      case 'finish':
        this.logger.info(`[stream:finish] usage=${JSON.stringify(chunk.totalUsage)} finishReason="${chunk.finishReason}"`);
        break;
      case 'finish-step':
        this.logger.info(`[stream:step-finish] finishReason="${chunk.finishReason}" usage=${JSON.stringify(chunk.usage)}`);
        break;
      case 'error':
        this.logger.error(`[stream:error] ${this.describeError(chunk.error)}`);
        break;
      case 'tool-call':
        if (!(SUBAGENT_TOOL_NAMES as readonly string[]).includes(chunk.toolName)) {
          this.logger.info(`[stream:tool-call] id="${chunk.toolCallId}" tool="${chunk.toolName}" input=${JSON.stringify(chunk.input)}`);
        }
        break;
      case 'tool-result':
        this.logger.info(`[stream:tool-result] id="${chunk.toolCallId}" tool="${chunk.toolName}" output=${JSON.stringify(chunk.output).slice(0, 500)}`);
        break;
      case 'tool-error':
        this.logger.info(`[stream:tool-error] id="${chunk.toolCallId}" tool="${chunk.toolName}" error=${JSON.stringify(chunk.error).slice(0, 500)}`);
        break;
    }
  }

  private describeError(error: unknown): string {
    if (error instanceof Error) return error.message;
    if (typeof error === 'string') return error;
    return JSON.stringify(error).slice(0, 300);
  }
}
