import { Injectable } from '@nestjs/common';
import { type CallSettings, type ModelMessage, stepCountIs, streamText, type TextStreamPart, type ToolSet } from 'ai';
import { PinoLogger } from 'nestjs-pino';
import { AiPort } from '@/server/shared/ports/ai.port';
import type { DomainStreamChunk } from '@/server/shared/types/stream-chunk.type';
import { AiContract } from '../../domain/contracts/ai.contract';
import { SubagentExecutorContract } from '../../domain/contracts/subagent-executor.contract';
import { ToolSetBuilderContract } from '../../domain/contracts/tool-set-builder.contract';
import type { AgentSnapshot, ModelSnapshot, SubagentStreamEvent, UserSettingsSnapshot, WorkspaceContext } from '../../domain/dtos/messages.dto';
import { ParsedUserPrompt, SUBAGENT_TOOL_NAMES } from '../../domain/dtos/messages.dto';
import { MessageEntity } from '../../domain/entities/message.entity';
import { AiSdkMapper } from '../mappers/ai-sdk.mapper';
import { ChunkHandlerMapFactory, type StreamState } from './chunk-handlers';

interface GenerateStreamParams {
  agent: AgentSnapshot;
  userSettings: UserSettingsSnapshot;
  parsedPrompt: ParsedUserPrompt[];
  history: MessageEntity[];
  model: ModelSnapshot;
  context?: WorkspaceContext;
  taskId: string;
  abortSignal?: AbortSignal;
}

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

const PROGRESSIVE_SKILL_DISCOVERY_INSTRUCTIONS = [
  'Ferramentas de skill:',
  '- Use search_tools/find_tools para descobrir search_skills, read_skill e execute_skill_script quando precisar de skills.',
  '- Chame essas ferramentas via execute_tool; elas não aparecem como tools top-level.',
  '- read_skill lê SKILL.md por padrão quando path não é informado. Para ler outro arquivo da skill, passe path explicitamente.',
  '- execute_skill_script só executa scripts declarados no manifest.json da skill.',
].join('\n');

@Injectable()
export class AiAdapter implements AiContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly aiPort: AiPort,
    private readonly toolSetBuilderContract: ToolSetBuilderContract,
    private readonly subagentExecutor: SubagentExecutorContract,
    private readonly chunkHandlerMapFactory: ChunkHandlerMapFactory,
    private readonly aiSdkMapper: AiSdkMapper,
  ) {}

  async *generateStream(params: GenerateStreamParams): AsyncGenerator<DomainStreamChunk | SubagentStreamEvent, string, unknown> {
    this.logger.info(`taskId=${params.taskId} agent=${params.agent.name} model=${params.model.name}`);
    const { agent, userSettings, parsedPrompt, history, model } = params;

    const settings = this.aiSdkMapper.toCallSettings(agent, userSettings, params.abortSignal);
    const message = this.aiSdkMapper.toModelMessages(parsedPrompt, history);

    const tools = this.toolSetBuilderContract.buildToolSet(agent.toolPermissions ?? [], {
      subagentToolNames: [...SUBAGENT_TOOL_NAMES],
      mcpPermissions: agent.mcpPermissions ?? [],
      abortSignal: params.abortSignal,
    }) as ToolSet;

    const result = this.buildStreamResult(agent, settings, message, model, tools, params.context);

    this.logger.info(`[stream:start] agent="${agent.name}" model="${model.name}" tools=[${Object.keys(tools).join(', ')}]`);

    const state: StreamState = { accumulatedText: '', insideThinkTag: false };

    yield* this.processChunkStream(agent, model, result, state, params.abortSignal);
    yield* this.tryFallbackText(result, state);
    this.emitEmptyResponseWarning(agent, state);

    this.logger.info(`completed`);
    return state.accumulatedText;
  }

  private async *processChunkStream(
    agent: AgentSnapshot,
    model: ModelSnapshot,
    result: ReturnType<typeof streamText>,
    state: StreamState,
    abortSignal?: AbortSignal,
  ): AsyncGenerator<TextStreamPart<ToolSet> | SubagentStreamEvent> {
    const handlers = this.chunkHandlerMapFactory.createMap(this.subagentExecutor, agent, model, [...SUBAGENT_TOOL_NAMES], abortSignal);

    for await (const chunk of result.fullStream) {
      yield* this.handleStreamChunk(chunk, handlers, state);
    }

    if (state.insideThinkTag) {
      yield { type: 'reasoning-end' } as unknown as TextStreamPart<ToolSet>;
    }
  }

  private async *handleStreamChunk(
    chunk: TextStreamPart<ToolSet>,
    handlers: ReturnType<ChunkHandlerMapFactory['createMap']>,
    state: StreamState,
  ): AsyncGenerator<TextStreamPart<ToolSet> | SubagentStreamEvent> {
    this.logger.debug(`[stream:chunk] type="${chunk.type}"`);
    this.logChunk(chunk);

    const isSubagentTool = chunk.type === 'tool-call' && (SUBAGENT_TOOL_NAMES as readonly string[]).includes(chunk.toolName);
    const handlerKey = isSubagentTool ? `tool-call:${chunk.toolName}` : chunk.type;

    const handler = handlers.get(handlerKey);
    if (handler) {
      yield* handler.handle(chunk as unknown as Parameters<typeof handler.handle>[0], state);
    } else {
      yield chunk;
    }
  }

  private buildStreamResult(
    agent: AgentSnapshot,
    settings: CallSettings,
    message: ModelMessage[],
    model: ModelSnapshot,
    tools: ToolSet,
    context?: WorkspaceContext,
  ) {
    const systemPrompt = [agent.systemPrompt || '', PROGRESSIVE_SKILL_DISCOVERY_INSTRUCTIONS, this.formatWorkspaceContext(context)]
      .filter(Boolean)
      .join('\n\n');
    return streamText({
      ...settings,
      model: this.aiPort.getModelInstance(model),
      ...this.buildProviderOptions(model),
      ...(systemPrompt ? { system: systemPrompt } : {}),
      messages: message,
      tools,
      stopWhen: stepCountIs(Object.keys(tools).length > 0 ? 25 : 1),
    });
  }

  private buildProviderOptions(model: ModelSnapshot): ReasoningProviderOptions | Record<string, never> {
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

  private isReasoningModel(modelName: string): boolean {
    return /(thinking|reasoning|deepseek-r1|qwen3|gpt-5|sonar-reasoning|kimi-k2)/i.test(modelName);
  }

  private async *tryFallbackText(result: ReturnType<typeof streamText>, state: StreamState): AsyncGenerator<TextStreamPart<ToolSet> | SubagentStreamEvent> {
    if (state.accumulatedText) return;

    try {
      const finalText = await result.text;
      if (finalText) {
        state.accumulatedText = finalText;
        yield { type: 'text-delta', textDelta: finalText } as unknown as TextStreamPart<ToolSet>;
        this.logger.info(`[stream:fallback] used result.text, length=${finalText.length}`);
      }
    } catch (err) {
      this.logger.warn('AI fallback text retrieval failed', err);
    }
  }

  private emitEmptyResponseWarning(agent: AgentSnapshot, state: StreamState): void {
    if (!state.accumulatedText) {
      this.logger.warn(`[stream:empty] agent="${agent.name}" returned empty response — API may have errored`);
    }
  }

  private formatWorkspaceContext(context?: WorkspaceContext): string {
    if (!context?.currentPath) return '';
    return `\n\nContexto do workspace:\n- Diretório atual do usuário: ${context.currentPath}`;
  }

  private logChunk(chunk: TextStreamPart<ToolSet>): void {
    const c = chunk as Record<string, unknown> & {
      stepNumber?: number;
      finishReason?: string;
      text?: string;
      error?: { message?: string; name?: string } | unknown;
      usage?: unknown;
      args?: unknown;
      input?: unknown;
      result?: unknown;
      output?: unknown;
      toolName?: string;
      toolCallId?: string;
    };
    switch (c.type) {
      case 'start-step':
        this.logger.info(`[stream:step-start] step=${c.stepNumber ?? '?'}`);
        break;
      case 'finish-step':
        this.logger.info(`[stream:step-finish] step=${c.stepNumber ?? '?'} finishReason="${c.finishReason}" textLen=${(c.text ?? '').length}`);
        break;
      case 'error': {
        const err = c.error as { message?: string; name?: string } | undefined;
        this.logger.error(`[stream:error] ${err?.message || err?.name || JSON.stringify(c.error).slice(0, 300)}`);
        break;
      }
      case 'finish':
        this.logger.info(`[stream:finish] usage=${JSON.stringify(c.usage)} finishReason="${c.finishReason}"`);
        break;
      case 'tool-call':
        if (typeof c.toolName === 'string' && !(SUBAGENT_TOOL_NAMES as readonly string[]).includes(c.toolName)) {
          this.logger.info(`[stream:tool-call] id="${c.toolCallId ?? ''}" tool="${c.toolName}" args=${JSON.stringify(c.args ?? c.input)}`);
        }
        break;
      case 'tool-result':
        this.logger.info(`[stream:tool-result] id="${c.toolCallId ?? ''}" tool="${c.toolName}" result=${JSON.stringify(c.result ?? c.output).slice(0, 500)}`);
        break;
      case 'tool-error':
        this.logger.info(`[stream:tool-error] id="${c.toolCallId ?? ''}" tool="${c.toolName}" error=${JSON.stringify(c.error ?? c.output).slice(0, 500)}`);
        break;
      case 'tool-output-available':
        this.logger.info(`[stream:tool-output-available] id="${c.toolCallId ?? ''}" output=${JSON.stringify(c.output).slice(0, 500)}`);
        break;
      case 'tool-output-error':
        this.logger.info(`[stream:tool-output-error] id="${c.toolCallId ?? ''}" error=${JSON.stringify(c.error ?? c.output).slice(0, 500)}`);
        break;
    }
  }
}
