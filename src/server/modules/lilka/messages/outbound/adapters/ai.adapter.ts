import { Injectable, Logger } from '@nestjs/common';
import { type ModelMessage, stepCountIs, streamText, type TextStreamPart, ToolSet } from 'ai';
import type { ModelEntity } from '@/server/modules/lilka/models/domain/entities/model.entity';
import type { AgentEntity } from '../../../agents/domain/entities/agent.entity';
import type { AiContract } from '../../domain/contracts/ai.contract';
import { SubagentExecutorService } from '../../domain/services/subagent-executor.service';
import { ToolSetBuilderService } from '../../domain/services/tool-set-builder.service';
import { AiPort } from '../ports/ai.port';
import type { GenerationSettings } from '../types/ai-settings.type';
import type { SubagentStreamEvent } from '../types/subagent.type';
import { createChunkHandlerMap, type StreamState } from './chunk-handlers';
import type { WorkspaceContext } from '../../inbound/dtos/stream.dtos';

interface GenerateStreamParams {
  agent: AgentEntity;
  settings: GenerationSettings;
  message: ModelMessage[];
  model: ModelEntity;
  context?: WorkspaceContext;
}

@Injectable()
export class AiAdapter implements AiContract {
  private readonly logger = new Logger(AiAdapter.name);

  constructor(
    private readonly aiPort: AiPort,
    private readonly toolSetBuilder: ToolSetBuilderService,
    private readonly subagentExecutor: SubagentExecutorService,
  ) {}

  public async *generateStream(
    params: GenerateStreamParams,
  ): AsyncGenerator<TextStreamPart<ToolSet> | SubagentStreamEvent, string, unknown> {
    const { agent, settings, message, model } = params;

    const tools = this.toolSetBuilder.buildToolSet(agent.toolPermissions ?? [], {
      subagentToolNames: SubagentExecutorService.SUBAGENT_TOOL_NAMES,
    });

    const result = this.buildStreamResult(agent, settings, message, model, tools, params.context);

    this.logger.log(
      `[stream:start] agent="${agent.name}" model="${model.name}" tools=[${Object.keys(tools).join(', ')}]`,
    );

    const state: StreamState = { accumulatedText: '', insideThinkTag: false };
    yield* this.processChunkStream(agent, model, result, state);

    yield* this.tryFallbackText(agent, result, state);
    this.emitEmptyResponseWarning(agent, state);

    return state.accumulatedText;
  }

  private buildStreamResult(
    agent: AgentEntity,
    settings: GenerationSettings,
    message: ModelMessage[],
    model: ModelEntity,
    tools: ToolSet,
    context?: WorkspaceContext,
  ) {
    return streamText({
      model: this.aiPort.getModelInstance(model),
      ...(() => {
        const systemPrompt = (agent.systemPrompt || '') + this.formatWorkspaceContext(context);
        return systemPrompt ? { system: systemPrompt } : {};
      })(),
      messages: message,
      temperature: settings.temperature,
      topP: settings.topP,
      maxOutputTokens: settings.maxTokens,
      abortSignal: AbortSignal.timeout(settings.timeout),
      toolChoice: settings.toolChoice,
      tools,
      stopWhen: stepCountIs(Object.keys(tools).length > 0 ? 25 : 1),
    });
  }

  private async *processChunkStream(
    agent: AgentEntity,
    model: ModelEntity,
    result: ReturnType<typeof streamText>,
    state: StreamState,
  ): AsyncGenerator<TextStreamPart<ToolSet> | SubagentStreamEvent> {
    const handlers = createChunkHandlerMap(
      this.subagentExecutor,
      agent,
      model,
      SubagentExecutorService.SUBAGENT_TOOL_NAMES,
    );

    for await (const chunk of result.fullStream) {
      this.logger.debug(`[stream:chunk] type="${chunk.type}"`);
      this.logChunk(chunk);

      const isSubagentTool =
        chunk.type === 'tool-call' &&
        SubagentExecutorService.SUBAGENT_TOOL_NAMES.includes(chunk.toolName);
      const handlerKey = isSubagentTool ? `tool-call:${chunk.toolName}` : chunk.type;

      const handler = handlers.get(handlerKey);
      if (handler) {
        yield* handler.handle(chunk, state);
      } else {
        yield chunk;
      }
    }

    if (state.insideThinkTag) {
      yield { type: 'reasoning-end' } as any;
    }
  }

  private async *tryFallbackText(
    _agent: AgentEntity,
    result: ReturnType<typeof streamText>,
    state: StreamState,
  ): AsyncGenerator<TextStreamPart<ToolSet> | SubagentStreamEvent> {
    if (state.accumulatedText) return;

    try {
      const finalText = await result.text;
      if (finalText) {
        state.accumulatedText = finalText;
        yield { type: 'text-delta', textDelta: finalText } as any;
        this.logger.log(`[stream:fallback] used result.text, length=${finalText.length}`);
      }
    } catch {
      // ignore fallback errors
    }
  }

  private emitEmptyResponseWarning(agent: AgentEntity, state: StreamState): void {
    if (!state.accumulatedText) {
      this.logger.warn(
        `[stream:empty] agent="${agent.name}" returned empty response — API may have errored`,
      );
    }
  }

  private formatWorkspaceContext(context?: WorkspaceContext): string {
    if (!context?.currentPath) return '';
    return `\n\nContexto do workspace:\n- Diretório atual do usuário: ${context.currentPath}`;
  }

  private logChunk(chunk: TextStreamPart<ToolSet>): void {
    const c = chunk as any;
    switch (chunk.type) {
      case 'start-step':
        this.logger.log(`[stream:step-start] step=${c.stepNumber ?? '?'}`);
        break;
      case 'finish-step':
        this.logger.log(
          `[stream:step-finish] step=${c.stepNumber ?? '?'} finishReason="${c.finishReason}" textLen=${(c.text ?? '').length}`,
        );
        break;
      case 'error':
        this.logger.error(
          `[stream:error] ${c.error?.message || c.error?.name || JSON.stringify(c.error).slice(0, 300)}`,
        );
        break;
      case 'finish':
        this.logger.log(
          `[stream:finish] usage=${JSON.stringify(c.usage)} finishReason="${c.finishReason}"`,
        );
        break;
      case 'tool-call':
        if (!SubagentExecutorService.SUBAGENT_TOOL_NAMES.includes(chunk.toolName)) {
          this.logger.log(
            `[stream:tool-call] tool="${chunk.toolName}" args=${JSON.stringify(c.args ?? c.input)}`,
          );
        }
        break;
      case 'tool-result':
        this.logger.log(
          `[stream:tool-result] tool="${c.toolName}" result=${JSON.stringify(c.result ?? c.output).slice(0, 500)}`,
        );
        break;
    }
  }
}
