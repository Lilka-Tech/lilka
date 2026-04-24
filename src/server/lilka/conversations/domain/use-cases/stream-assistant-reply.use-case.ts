import { Injectable, NotFoundException } from '@nestjs/common';
import { type TextStreamPart, type ToolSet } from 'ai';
import { PinoLogger } from 'nestjs-pino';
import { AgentLookupContract } from '../contracts/agent-lookup.contract';
import { AttachmentReaderContract } from '../contracts/attachment-reader.contract';
import { MessageStreamerContract } from '../contracts/message-streamer.contract';
import { TaskOrchestratorContract } from '../contracts/task-orchestrator.contract';
import { UserProfileLookupContract } from '../contracts/user-profile-lookup.contract';
import {
  type AgentModelRef,
  type ConversationMessageInput as ConversationMessage,
  ConversationMessageContent,
  type StreamAssistantReplyInput,
  type TaskProgressChunk,
} from '../dtos/conversation.dto';
import type { ConversationEntity } from '../entities/conversation.entity';
import { ConversationRepository } from '../repositories/conversation.repository';
import { AppendMessageUseCase } from './append-message.use-case';

@Injectable()
export class StreamAssistantReplyUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly conversationRepository: ConversationRepository,
    private readonly appendMessageUseCase: AppendMessageUseCase,
    private readonly agentLookup: AgentLookupContract,
    private readonly messageStreamer: MessageStreamerContract,
    private readonly taskOrchestrator: TaskOrchestratorContract,
    private readonly userProfileLookup: UserProfileLookupContract,
    private readonly attachmentReader: AttachmentReaderContract,
  ) {
    this.logger.setContext(StreamAssistantReplyUseCase.name);
  }

  async *execute(input: StreamAssistantReplyInput): AsyncGenerator<TextStreamPart<ToolSet>, void, unknown> {
    this.logger.info(`input=${JSON.stringify({ conversationId: input.conversationId })}`);

    const conversation = await this.conversationRepository.findById(input.conversationId);
    if (!conversation) {
      throw new NotFoundException(`Conversation ${input.conversationId} not found`);
    }

    if (conversation.kind === 'agent') {
      yield* this.streamForAgent(conversation, input.userPrompt, input.attachments);
      return;
    }

    if (conversation.kind === 'agency') {
      yield* this.streamForAgency(conversation, input.userPrompt, input.attachments);
      return;
    }

    throw new NotFoundException(`Unsupported conversation kind: ${conversation.kind}`);
  }

  private async *streamForAgent(
    conversation: ConversationEntity,
    userPrompt: string,
    attachments?: Array<{ id: string; name: string; mimeType: string; size: number }>,
  ): AsyncGenerator<TextStreamPart<ToolSet>, void, unknown> {
    const agent = await this.agentLookup.queryAgentById(conversation.targetId);
    if (!agent) throw new NotFoundException(`Agent ${conversation.targetId} not found`);
    const now = new Date().toISOString();
    const userProfile = await this.userProfileLookup.getOrCreate();
    const content = await this.attachmentReader.hydrateContentParts(userPrompt, attachments, userProfile.id);
    await this.appendMessageUseCase.execute({
      conversationId: conversation.id,
      message: { role: 'user', content, attachments, createdAt: now },
    });

    const task = await this.taskOrchestrator.createRawTask({
      userPrompt,
      userProfileId: userProfile.id,
      agentId: agent.id,
    });
    if (!task) throw new NotFoundException(`Failed to create task for agent ${conversation.targetId}`);

    const startedAt = Date.now();
    await this.taskOrchestrator.updateTaskExecutionState(task.id, 'running');
    try {
      const stream = this.messageStreamer.generateStream({
        taskId: task.id,
        userPrompt,
        content,
        agentId: agent.id,
      });
      const result = yield* this.forwardStream(stream);
      const durationMs = Date.now() - startedAt;

      await this.persistAssistantMessage(conversation.id, result.accumulated, durationMs, result.toolCalls);
      await this.taskOrchestrator.updateTaskMetrics(task.id, {
        tokensIn: result.tokensIn || null,
        tokensOut: result.tokensOut || null,
        costUsd: this.calculateCostUsd(result.tokensIn, result.tokensOut, agent.model ?? null),
        durationMs,
      });
      await this.taskOrchestrator.updateTaskExecutionState(task.id, 'completed', result.accumulated);
    } catch (err) {
      await this.taskOrchestrator.updateTaskExecutionState(task.id, 'failed');
      throw err;
    }
  }

  /**
   * Agency streaming: persists the task (without triggering execution),
   * arms the progress subscriber BEFORE dispatching execution, then calls
   * the orchestrator's `executeTask` fire-and-forget. The subscribe-before-
   * dispatch order avoids the race where fast steps emit their first
   * text-delta before the consumer is listening — `events.on()` only
   * buffers events emitted after the listener is attached.
   * The `done`/`error` terminal chunk from the orchestrator's finally
   * block signals end-of-stream.
   */
  private async *streamForAgency(
    conversation: ConversationEntity,
    userPrompt: string,
    attachments?: Array<{ id: string; name: string; mimeType: string; size: number }>,
  ): AsyncGenerator<TextStreamPart<ToolSet>, void, unknown> {
    const now = new Date().toISOString();
    const userProfile = await this.userProfileLookup.getOrCreate();
    const content = await this.attachmentReader.hydrateContentParts(userPrompt, attachments, userProfile.id);
    await this.appendMessageUseCase.execute({
      conversationId: conversation.id,
      message: { role: 'user', content, attachments, createdAt: now },
    });

    // Persist the task row without firing execution (CreateTaskUseCase would
    // auto-execute; we need to subscribe first).
    const task = await this.taskOrchestrator.createAgencyTask({
      userPrompt,
      agencyId: conversation.targetId,
      userProfileId: userProfile.id,
    });
    if (!task) throw new NotFoundException(`Failed to create task for agency ${conversation.targetId}`);

    // 1) Arm the listener (events.on registers the handler synchronously)
    const progress = this.taskOrchestrator.subscribeProgress(task.id);
    // 2) Kick execution (fire-and-forget; errors surface as 'error' chunk
    //    through the progress stream's finally block)
    this.taskOrchestrator.executeTask(task.id).catch((err) => {
      this.logger.error(`taskOrchestrator.executeTask failed for ${task.id}: ${err instanceof Error ? err.message : String(err)}`);
    });

    const startedAt = Date.now();
    let erroredWith: string | null = null;
    const state = this.createForwardState();

    for await (const chunk of progress) {
      if (chunk.type === 'done') break;
      if (chunk.type === 'error') {
        erroredWith = chunk.text ?? 'Agency execution failed';
        break;
      }
      const part = this.forwardTaskProgressChunk(chunk, state);
      if (part) yield part;
    }

    if (erroredWith) {
      if (state.accumulated) await this.persistAssistantMessage(conversation.id, state.accumulated, Date.now() - startedAt, state.toolCalls);
      throw new Error(erroredWith);
    }

    await this.persistAssistantMessage(conversation.id, state.accumulated, Date.now() - startedAt, state.toolCalls);
  }

  private async persistAssistantMessage(
    conversationId: string,
    accumulated: string,
    durationMs: number,
    toolCalls?: ConversationMessage['toolCalls'],
  ): Promise<void> {
    if (!accumulated) {
      this.logger.warn(`[stream:empty] conversation=${conversationId} returned empty response`);
      return;
    }
    await this.appendMessageUseCase.execute({
      conversationId,
      message: {
        role: 'assistant',
        content: ConversationMessageContent.text(accumulated),
        ...(toolCalls?.length ? { toolCalls } : {}),
        durationMs,
        createdAt: new Date().toISOString(),
      },
    });
  }

  private async *forwardStream(
    stream: AsyncGenerator<unknown, string, unknown>,
  ): AsyncGenerator<
    TextStreamPart<ToolSet>,
    { accumulated: string; toolCalls: NonNullable<ConversationMessage['toolCalls']>; tokensIn: number; tokensOut: number },
    unknown
  > {
    const state = this.createForwardState();
    const iterator = stream[Symbol.asyncIterator]();
    while (true) {
      const { value, done } = await iterator.next();
      if (done) {
        if (!state.accumulated && value) {
          state.accumulated = value;
          yield { type: 'text-delta', text: value, textDelta: value } as unknown as TextStreamPart<ToolSet>;
        }
        return state;
      }
      const part = this.forwardStreamPart(value, state);
      if (part) yield part;
    }
  }

  private createForwardState(): { accumulated: string; toolCalls: NonNullable<ConversationMessage['toolCalls']>; tokensIn: number; tokensOut: number } {
    return { accumulated: '', toolCalls: [], tokensIn: 0, tokensOut: 0 };
  }

  private forwardTaskProgressChunk(
    chunk: TaskProgressChunk,
    state: { accumulated: string; toolCalls: NonNullable<ConversationMessage['toolCalls']>; tokensIn: number; tokensOut: number },
  ): TextStreamPart<ToolSet> | null {
    if (chunk.type === 'text-delta') {
      const text = chunk.text ?? '';
      if (text) state.accumulated += text;
      return { type: 'text-delta', text, textDelta: text } as unknown as TextStreamPart<ToolSet>;
    }
    if (chunk.type === 'reasoning') {
      return { type: 'reasoning-delta', text: chunk.text, textDelta: chunk.text } as unknown as TextStreamPart<ToolSet>;
    }
    if (chunk.type === 'tool-call') {
      this.captureToolCall(state.toolCalls, chunk);
      return { type: 'tool-call', toolName: chunk.toolName, input: chunk.args, args: chunk.args } as unknown as TextStreamPart<ToolSet>;
    }
    if (chunk.type === 'tool-result') {
      this.captureToolResult(state.toolCalls, chunk);
      return { type: 'tool-result', toolName: chunk.toolName, output: chunk.result, result: chunk.result } as unknown as TextStreamPart<ToolSet>;
    }
    return chunk as unknown as TextStreamPart<ToolSet>;
  }

  private forwardStreamPart(
    part: unknown,
    state: { accumulated: string; toolCalls: NonNullable<ConversationMessage['toolCalls']>; tokensIn: number; tokensOut: number },
  ): TextStreamPart<ToolSet> | null {
    if (!part || typeof part !== 'object' || !('type' in part)) return null;
    const typed = part as { type?: string } & Record<string, unknown>;
    if (typed.type === 'text-delta') {
      const text = this.extractDeltaText(part);
      if (text) state.accumulated += text;
    } else if (typed.type === 'tool-call') {
      this.captureToolCall(state.toolCalls, typed);
    } else if (typed.type === 'tool-result') {
      this.captureToolResult(state.toolCalls, typed);
    } else if (typed.type === 'finish' && typeof typed.usage === 'object' && typed.usage) {
      const usage = typed.usage as {
        inputTokens?: number;
        outputTokens?: number;
        promptTokens?: number;
        completionTokens?: number;
        totalInputTokens?: number;
        totalOutputTokens?: number;
      };
      state.tokensIn += usage.inputTokens ?? usage.promptTokens ?? usage.totalInputTokens ?? 0;
      state.tokensOut += usage.outputTokens ?? usage.completionTokens ?? usage.totalOutputTokens ?? 0;
    }
    return part as TextStreamPart<ToolSet>;
  }

  private captureToolCall(toolCalls: NonNullable<ConversationMessage['toolCalls']>, part: Record<string, unknown>): void {
    const name = typeof part.toolName === 'string' ? part.toolName : typeof part.name === 'string' ? part.name : 'tool';
    const input = this.stringifyToolPayload(part.input ?? part.args ?? {});
    toolCalls.push({ name, input });
  }

  private captureToolResult(toolCalls: NonNullable<ConversationMessage['toolCalls']>, part: Record<string, unknown>): void {
    const name = typeof part.toolName === 'string' ? part.toolName : typeof part.name === 'string' ? part.name : 'tool';
    const output = this.stringifyToolPayload(part.output ?? part.result ?? '');
    const match = [...toolCalls].reverse().find((toolCall) => toolCall.name === name && !toolCall.output);
    if (match) {
      match.output = output;
      return;
    }
    toolCalls.push({ name, input: '', output });
  }

  private stringifyToolPayload(value: unknown): string {
    if (typeof value === 'string') return value;
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }

  private extractDeltaText(part: unknown): string {
    return (part as { text?: string }).text ?? (part as { textDelta?: string }).textDelta ?? (part as { delta?: string }).delta ?? '';
  }

  private calculateCostUsd(tokensIn: number, tokensOut: number, model: AgentModelRef | null): number | null {
    if (!model?.pricePerMTokensIn && !model?.pricePerMTokensOut) return null;
    const inputCost = (tokensIn / 1_000_000) * (model.pricePerMTokensIn ?? 0);
    const outputCost = (tokensOut / 1_000_000) * (model.pricePerMTokensOut ?? 0);
    return Number((inputCost + outputCost).toFixed(8));
  }
}
