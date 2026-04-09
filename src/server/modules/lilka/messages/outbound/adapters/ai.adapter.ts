import { Injectable, Logger } from '@nestjs/common';
import { type ModelMessage, stepCountIs, streamText, type TextStreamPart, ToolSet } from 'ai';
import type { ModelEntity } from '@/server/modules/lilka/models/domain/entities/model.entity';
import type { AgentEntity } from '../../../agents/domain/entities/agent.entity';
import type { AiContract } from '../../domain/contracts/ai.contract';
import { SubagentExecutorService } from '../../domain/services/subagent-executor.service';
import { ToolSetBuilderService } from '../../domain/services/tool-set-builder.service';
import { ToolApprovalService } from '../../domain/services/tool-approval.service';
import { AiPort } from '../ports/ai.port';
import type { GenerationSettings } from '../types/ai-settings.type';
import type { SubagentStreamEvent } from '../types/subagent.type';
import type { AppStreamToolApprovalRequest } from '../../domain/types/stream-events';
import { createChunkHandlerMap, type StreamState } from './chunk-handlers';
import type { WorkspaceContext } from '../../inbound/dtos/stream.dtos';

interface GenerateStreamParams {
  agent: AgentEntity;
  settings: GenerationSettings;
  message: ModelMessage[];
  model: ModelEntity;
  context?: WorkspaceContext;
  taskId: string;
}

@Injectable()
export class AiAdapter implements AiContract {
  private readonly logger = new Logger(AiAdapter.name);

  constructor(
    private readonly aiPort: AiPort,
    private readonly toolSetBuilder: ToolSetBuilderService,
    private readonly subagentExecutor: SubagentExecutorService,
    private readonly toolApprovalService: ToolApprovalService,
  ) {}

  public async *generateStream(
    params: GenerateStreamParams,
  ): AsyncGenerator<TextStreamPart<ToolSet> | SubagentStreamEvent | AppStreamToolApprovalRequest, string, unknown> {
    const { agent, settings, message, model, taskId } = params;

    const permissions = agent.toolPermissions ?? [];
    const approvalRequired = this.toolSetBuilder.extractApprovalRequired(permissions);
    const tools = this.toolSetBuilder.buildToolSet(permissions, {
      subagentToolNames: SubagentExecutorService.SUBAGENT_TOOL_NAMES,
    });

    // Wrap tools that need approval with an intercepting execute function
    const approvalEmitter = this.createApprovalEmitter();
    const streamRequestIds: string[] = [];
    if (approvalRequired.size > 0) {
      this.wrapToolsWithApproval(tools, approvalRequired, approvalEmitter, taskId, streamRequestIds);
    }

    const result = this.buildStreamResult(agent, settings, message, model, tools, params.context);

    this.logger.log(
      `[stream:start] agent="${agent.name}" model="${model.name}" tools=[${Object.keys(tools).join(', ')}] approvalRequired=[${Array.from(approvalRequired).join(', ')}]`,
    );

    const state: StreamState = { accumulatedText: '', insideThinkTag: false };

    try {
      yield* this.processChunkStreamWithApproval(agent, model, result, state, approvalEmitter);

      yield* this.tryFallbackText(agent, result, state);
      this.emitEmptyResponseWarning(agent, state);
    } finally {
      // Clean up any pending approvals from this stream
      for (const id of streamRequestIds) {
        this.toolApprovalService.cancelById(id);
      }
    }

    return state.accumulatedText;
  }

  private createApprovalEmitter() {
    const queue: AppStreamToolApprovalRequest[] = [];
    let notifyWaiter: (() => void) | null = null;

    return {
      emit(event: AppStreamToolApprovalRequest) {
        queue.push(event);
        // Wake up any pending waitForEvent call
        if (notifyWaiter) {
          notifyWaiter();
          notifyWaiter = null;
        }
      },
      drain(): AppStreamToolApprovalRequest[] {
        return queue.splice(0, queue.length);
      },
      /** Returns a promise that resolves when a new event is emitted */
      waitForEvent(): Promise<void> {
        if (queue.length > 0) return Promise.resolve();
        return new Promise<void>((resolve) => {
          notifyWaiter = resolve;
        });
      },
    };
  }

  private wrapToolsWithApproval(
    tools: ToolSet,
    approvalRequired: Set<string>,
    approvalEmitter: ReturnType<typeof this.createApprovalEmitter>,
    taskId: string,
    streamRequestIds: string[],
  ): void {
    for (const toolName of approvalRequired) {
      const t = tools[toolName] as any;
      if (!t?.execute) continue;

      const originalExecute = t.execute;
      const approvalService = this.toolApprovalService;
      const logger = this.logger;

      t.execute = async (args: unknown, context: unknown) => {
        const requestId = crypto.randomUUID();
        streamRequestIds.push(requestId);
        logger.log(`[approval:request] tool="${toolName}" requestId="${requestId}" taskId="${taskId}"`);

        approvalEmitter.emit({
          type: 'tool-approval-request',
          requestId,
          taskId,
          toolName,
          args: (args && typeof args === 'object' ? args : {}) as Record<string, unknown>,
        });

        const approved = await approvalService.requestApproval(requestId, taskId);

        if (!approved) {
          logger.log(`[approval:denied] tool="${toolName}" requestId="${requestId}"`);
          return { error: 'Tool execution denied by user' };
        }

        logger.log(`[approval:approved] tool="${toolName}" requestId="${requestId}"`);
        return originalExecute(args, context);
      };
    }
  }

  private async *processChunkStreamWithApproval(
    agent: AgentEntity,
    model: ModelEntity,
    result: ReturnType<typeof streamText>,
    state: StreamState,
    approvalEmitter: ReturnType<typeof this.createApprovalEmitter>,
  ): AsyncGenerator<TextStreamPart<ToolSet> | SubagentStreamEvent | AppStreamToolApprovalRequest> {
    const handlers = createChunkHandlerMap(
      this.subagentExecutor,
      agent,
      model,
      SubagentExecutorService.SUBAGENT_TOOL_NAMES,
    );

    // Use a race-based approach to avoid deadlock: the stream may block
    // waiting for a tool result while the tool is waiting for user approval.
    // We need to yield approval events even when the stream is blocked.
    const iterator = result.fullStream[Symbol.asyncIterator]();
    let streamDone = false;

    while (!streamDone) {
      // Race: next stream chunk vs. new approval event
      const nextChunkPromise = iterator.next().then(
        (r) => ({ source: 'stream' as const, result: r }),
      );
      const approvalWaitPromise = approvalEmitter.waitForEvent().then(
        () => ({ source: 'approval' as const }),
      );

      const winner = await Promise.race([nextChunkPromise, approvalWaitPromise]);

      // Always drain approval events first
      for (const approvalEvent of approvalEmitter.drain()) {
        yield approvalEvent;
      }

      if (winner.source === 'approval') {
        // Approval event was emitted while stream was blocked — loop back
        // to race again (the stream chunk promise is still pending)
        // We need to keep racing with the same nextChunkPromise
        let chunkResolved = false;
        while (!chunkResolved) {
          const nextApprovalWait = approvalEmitter.waitForEvent().then(
            () => ({ source: 'approval' as const }),
          );
          const innerWinner = await Promise.race([nextChunkPromise, nextApprovalWait]);

          for (const approvalEvent of approvalEmitter.drain()) {
            yield approvalEvent;
          }

          if (innerWinner.source === 'stream') {
            const { result: iterResult } = innerWinner;
            if (iterResult.done) {
              streamDone = true;
            } else {
              yield* this.handleStreamChunk(iterResult.value, handlers, state);
            }
            chunkResolved = true;
          }
          // else: another approval event came in, drain and loop
        }
      } else {
        // Stream chunk arrived
        const { result: iterResult } = winner;
        if (iterResult.done) {
          streamDone = true;
        } else {
          yield* this.handleStreamChunk(iterResult.value, handlers, state);
        }
      }
    }

    // Drain any remaining approval events
    for (const approvalEvent of approvalEmitter.drain()) {
      yield approvalEvent;
    }

    if (state.insideThinkTag) {
      yield { type: 'reasoning-end' } as any;
    }
  }

  private async *handleStreamChunk(
    chunk: TextStreamPart<ToolSet>,
    handlers: ReturnType<typeof createChunkHandlerMap>,
    state: StreamState,
  ): AsyncGenerator<TextStreamPart<ToolSet> | SubagentStreamEvent | AppStreamToolApprovalRequest> {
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
