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

type ForwardState = {
  accumulated: string;
  toolCalls: NonNullable<ConversationMessage['toolCalls']>;
  parts: NonNullable<ConversationMessage['parts']>;
  completedReasoningText: string;
  tokensIn: number;
  tokensOut: number;
  currentTextPart: Extract<NonNullable<ConversationMessage['parts']>[number], { type: 'text' }> | null;
  currentReasoningPart: Extract<NonNullable<ConversationMessage['parts']>[number], { type: 'reasoning' }> | null;
};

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
      yield* this.streamForAgent(conversation, input.userPrompt, input.agentId, input.attachments);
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
    agentId?: string,
    attachments?: Array<{ id: string; name: string; mimeType: string; size: number }>,
  ): AsyncGenerator<TextStreamPart<ToolSet>, void, unknown> {
    const targetAgentId = agentId ?? conversation.targetId;
    const agent = await this.agentLookup.queryAgentById(targetAgentId);
    if (!agent) throw new NotFoundException(`Agent ${targetAgentId} not found`);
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
    if (!task) throw new NotFoundException(`Failed to create task for agent ${targetAgentId}`);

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

      await this.persistAssistantMessage(conversation.id, result.accumulated, durationMs, result.toolCalls, result.parts);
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
      if (state.accumulated || state.toolCalls.length || state.parts.length) {
        await this.persistAssistantMessage(conversation.id, state.accumulated, Date.now() - startedAt, state.toolCalls, state.parts);
      }
      throw new Error(erroredWith);
    }

    await this.persistAssistantMessage(conversation.id, state.accumulated, Date.now() - startedAt, state.toolCalls, state.parts);
  }

  private async persistAssistantMessage(
    conversationId: string,
    accumulated: string,
    durationMs: number,
    toolCalls?: ConversationMessage['toolCalls'],
    parts?: ConversationMessage['parts'],
  ): Promise<void> {
    if (!accumulated && !toolCalls?.length && !parts?.length) {
      this.logger.warn(`[stream:empty] conversation=${conversationId} returned empty response`);
      return;
    }
    await this.appendMessageUseCase.execute({
      conversationId,
      message: {
        role: 'assistant',
        content: ConversationMessageContent.text(accumulated),
        ...(toolCalls?.length ? { toolCalls } : {}),
        ...(parts?.length ? { parts } : {}),
        durationMs,
        createdAt: new Date().toISOString(),
      },
    });
  }

  private async *forwardStream(stream: AsyncGenerator<unknown, string, unknown>): AsyncGenerator<TextStreamPart<ToolSet>, ForwardState, unknown> {
    const state = this.createForwardState();
    const iterator = stream[Symbol.asyncIterator]();
    while (true) {
      const { value, done } = await iterator.next();
      if (done) {
        this.closeReasoningPart(state);
        if (!state.accumulated && value) {
          state.accumulated = value;
          this.appendTextPart(state, value);
          yield { type: 'text-delta', text: value, textDelta: value } as unknown as TextStreamPart<ToolSet>;
        }
        return state;
      }
      const part = this.forwardStreamPart(value, state);
      if (part) yield part;
    }
  }

  private createForwardState(): ForwardState {
    return {
      accumulated: '',
      toolCalls: [],
      parts: [],
      completedReasoningText: '',
      tokensIn: 0,
      tokensOut: 0,
      currentTextPart: null,
      currentReasoningPart: null,
    };
  }

  private forwardTaskProgressChunk(chunk: TaskProgressChunk, state: ForwardState): TextStreamPart<ToolSet> | null {
    const agentName = chunk.agentName ?? chunk.stepName;
    const stepName = chunk.stepName;
    if (chunk.type === 'text-delta') {
      const text = chunk.text ?? '';
      if (text) state.accumulated += text;
      this.appendTextPart(state, text, agentName, stepName);
      return { type: 'text-delta', text, textDelta: text } as unknown as TextStreamPart<ToolSet>;
    }
    if (chunk.type === 'reasoning') {
      this.appendReasoningPart(state, chunk.text ?? '', agentName, stepName);
      return { type: 'reasoning-delta', text: chunk.text, textDelta: chunk.text } as unknown as TextStreamPart<ToolSet>;
    }
    if (chunk.type === 'tool-call') {
      const toolCall = this.captureToolCall(state.toolCalls, chunk);
      this.appendToolCallPart(state, toolCall, agentName, stepName);
      return {
        type: 'tool-call',
        toolCallId: toolCall.id,
        toolName: chunk.toolName,
        input: chunk.args,
        args: chunk.args,
      } as unknown as TextStreamPart<ToolSet>;
    }
    if (chunk.type === 'tool-result') {
      const toolCall = this.captureToolResult(state.toolCalls, chunk);
      this.updateToolResultPart(state, toolCall, agentName, stepName);
      return {
        type: 'tool-result',
        toolCallId: toolCall.id,
        toolName: chunk.toolName,
        output: chunk.result,
        result: chunk.result,
      } as unknown as TextStreamPart<ToolSet>;
    }
    return chunk as unknown as TextStreamPart<ToolSet>;
  }

  private forwardStreamPart(part: unknown, state: ForwardState): TextStreamPart<ToolSet> | null {
    if (!part || typeof part !== 'object' || !('type' in part)) return null;
    const typed = part as { type?: string } & Record<string, unknown>;
    if (typed.type === 'text-delta') {
      const text = this.extractDeltaText(part);
      if (text) state.accumulated += text;
      this.appendTextPart(state, text);
    } else if (typed.type === 'reasoning-start') {
      this.closeReasoningPart(state);
      state.currentTextPart = null;
      state.currentReasoningPart = { type: 'reasoning', text: '', isActive: true };
      state.parts.push(state.currentReasoningPart);
    } else if (typed.type === 'reasoning-delta' || typed.type === 'reasoning') {
      this.appendReasoningPart(state, this.extractDeltaText(part));
    } else if (typed.type === 'reasoning-end') {
      this.closeReasoningPart(state);
    } else if (typed.type === 'tool-call') {
      const toolCall = this.captureToolCall(state.toolCalls, typed);
      this.appendToolCallPart(state, toolCall);
    } else if (typed.type === 'tool-result') {
      const toolCall = this.captureToolResult(state.toolCalls, typed);
      this.updateToolResultPart(state, toolCall);
    } else if (typed.type === 'tool-error') {
      const toolCall = this.captureToolResult(state.toolCalls, {
        ...typed,
        output: { error: typed.error ?? typed.output ?? typed.result ?? 'Tool execution failed' },
      });
      this.updateToolResultPart(state, toolCall);
      return {
        type: 'tool-result',
        toolCallId: toolCall.id,
        toolName: toolCall.name,
        output: toolCall.output,
        result: toolCall.output,
      } as unknown as TextStreamPart<ToolSet>;
    } else if (typed.type === 'tool-output-available') {
      const toolCall = this.captureToolResult(state.toolCalls, typed);
      this.updateToolResultPart(state, toolCall);
      return {
        type: 'tool-result',
        toolCallId: toolCall.id,
        toolName: toolCall.name,
        output: toolCall.output,
        result: toolCall.output,
      } as unknown as TextStreamPart<ToolSet>;
    } else if (typed.type === 'tool-output-error' || typed.type === 'tool-output-denied') {
      const toolCall = this.captureToolResult(state.toolCalls, {
        ...typed,
        output:
          typed.type === 'tool-output-denied'
            ? { error: 'Tool output denied' }
            : { error: typed.errorText ?? typed.error ?? typed.output ?? 'Tool output failed' },
      });
      this.updateToolResultPart(state, toolCall);
      return {
        type: 'tool-result',
        toolCallId: toolCall.id,
        toolName: toolCall.name,
        output: toolCall.output,
        result: toolCall.output,
      } as unknown as TextStreamPart<ToolSet>;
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

  private appendTextPart(state: ForwardState, text: string, agentName?: string, stepName?: string): void {
    if (!text) return;
    this.closeReasoningPart(state);
    if (state.currentTextPart && state.currentTextPart.agentName === agentName && state.currentTextPart.stepName === stepName) {
      state.currentTextPart.text += text;
      return;
    }
    state.currentTextPart = { type: 'text', text, ...(agentName ? { agentName } : {}), ...(stepName ? { stepName } : {}) };
    state.currentReasoningPart = null;
    state.parts.push(state.currentTextPart);
  }

  private appendReasoningPart(state: ForwardState, text: string, agentName?: string, stepName?: string): void {
    if (!state.currentReasoningPart || state.currentReasoningPart.agentName !== agentName || state.currentReasoningPart.stepName !== stepName) {
      this.closeReasoningPart(state);
      state.currentReasoningPart = { type: 'reasoning', text: '', isActive: true, ...(agentName ? { agentName } : {}), ...(stepName ? { stepName } : {}) };
      state.currentTextPart = null;
      state.parts.push(state.currentReasoningPart);
    }
    const delta = this.extractReasoningDelta(state, text);
    if (delta) state.currentReasoningPart.text += delta;
  }

  private closeReasoningPart(state: ForwardState): void {
    if (!state.currentReasoningPart) return;
    state.currentReasoningPart.isActive = false;
    if (state.currentReasoningPart.text) {
      state.completedReasoningText += state.currentReasoningPart.text;
    }
    state.currentReasoningPart = null;
  }

  private extractReasoningDelta(state: ForwardState, text: string): string {
    if (!text || !state.currentReasoningPart) return text;
    const currentText = state.currentReasoningPart.text;
    const fullSeenText = `${state.completedReasoningText}${currentText}`;
    if (fullSeenText && text.startsWith(fullSeenText)) return text.slice(fullSeenText.length);
    if (currentText && text.startsWith(currentText)) return text.slice(currentText.length);
    if (state.completedReasoningText && text.startsWith(state.completedReasoningText)) return text.slice(state.completedReasoningText.length);
    return text;
  }

  private appendToolCallPart(
    state: ForwardState,
    toolCall: NonNullable<ConversationMessage['toolCalls']>[number],
    agentName?: string,
    stepName?: string,
  ): void {
    this.closeReasoningPart(state);
    state.currentTextPart = null;
    const existing = this.findToolCallPart(state, toolCall, agentName);
    const next = {
      type: 'tool-call' as const,
      ...(toolCall.id ? { id: toolCall.id } : {}),
      name: toolCall.name,
      input: toolCall.input,
      ...(toolCall.output ? { output: toolCall.output } : {}),
      ...(agentName ? { agentName } : {}),
      ...(stepName ? { stepName } : {}),
    };
    if (existing) Object.assign(existing, next, existing.output && !next.output ? { output: existing.output } : {});
    else state.parts.push(next);
  }

  private updateToolResultPart(
    state: ForwardState,
    toolCall: NonNullable<ConversationMessage['toolCalls']>[number],
    agentName?: string,
    stepName?: string,
  ): void {
    const match = this.findToolCallPart(state, toolCall, agentName);
    if (match) {
      match.output = toolCall.output;
      return;
    }
    this.appendToolCallPart(state, toolCall, agentName, stepName);
  }

  private captureToolCall(
    toolCalls: NonNullable<ConversationMessage['toolCalls']>,
    part: Record<string, unknown>,
  ): NonNullable<ConversationMessage['toolCalls']>[number] {
    const name = typeof part.toolName === 'string' ? part.toolName : typeof part.name === 'string' ? part.name : 'tool';
    const id = this.extractToolCallId(part);
    const input = this.stringifyToolPayload(part.input ?? part.args ?? {});
    const match = [...toolCalls].reverse().find((toolCall) => (id ? toolCall.id === id : toolCall.name === name && !toolCall.output));
    if (match) {
      match.name = name;
      match.input = input || match.input;
      return match;
    }
    const toolCall = { ...(id ? { id } : {}), name, input };
    toolCalls.push(toolCall);
    return toolCall;
  }

  private captureToolResult(
    toolCalls: NonNullable<ConversationMessage['toolCalls']>,
    part: Record<string, unknown>,
  ): NonNullable<ConversationMessage['toolCalls']>[number] {
    const id = this.extractToolCallId(part);
    const name =
      typeof part.toolName === 'string'
        ? part.toolName
        : typeof part.name === 'string'
          ? part.name
          : id
            ? (toolCalls.find((toolCall) => toolCall.id === id)?.name ?? 'tool')
            : 'tool';
    const output = this.stringifyToolPayload(part.output ?? part.result ?? '');
    const match = [...toolCalls].reverse().find((toolCall) => (id ? toolCall.id === id : toolCall.name === name));
    if (match) {
      match.output = output;
      return match;
    }
    const toolCall = { ...(id ? { id } : {}), name, input: '', output };
    toolCalls.push(toolCall);
    return toolCall;
  }

  private findToolCallPart(
    state: ForwardState,
    toolCall: NonNullable<ConversationMessage['toolCalls']>[number],
    agentName?: string,
  ): (NonNullable<ConversationMessage['parts']>[number] & { type: 'tool-call' }) | undefined {
    return [...state.parts]
      .reverse()
      .find(
        (part): part is NonNullable<ConversationMessage['parts']>[number] & { type: 'tool-call' } =>
          part.type === 'tool-call' && (toolCall.id ? part.id === toolCall.id : part.name === toolCall.name) && (!agentName || part.agentName === agentName),
      );
  }

  private extractToolCallId(part: Record<string, unknown>): string | undefined {
    return typeof part.toolCallId === 'string' ? part.toolCallId : typeof part.id === 'string' ? part.id : undefined;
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
