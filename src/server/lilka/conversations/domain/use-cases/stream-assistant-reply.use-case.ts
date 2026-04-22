import { Injectable, NotFoundException } from '@nestjs/common';
import { type ModelMessage, streamText, type TextStreamPart, type ToolSet } from 'ai';
import { PinoLogger } from 'nestjs-pino';
import { QueryAgentByIdUseCase } from '@/server/lilka/agents/domain/use-cases/query-agent-by-id.use-case';
import { TaskRepository } from '@/server/lilka/tasks/domain/repositories/task.repository';
import { TaskStreamService } from '@/server/lilka/tasks/domain/services/task-stream.service';
import { ExecuteTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/execute-task.use-case';
import { GetOrCreateUserProfileUseCase } from '@/server/lilka/user-profile/domain/use-cases/get-or-create-user-profile.use-case';
import { GetOrCreateDefaultUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case';
import { AiPort } from '@/server/shared/ports/ai.port';
import type { ConversationEntity } from '../entities/conversation.entity';
import type { ConversationMessageInput as ConversationMessage, StreamAssistantReplyInput } from '../dtos/conversation.dto';
import { ConversationRepository } from '../repositories/conversation.repository';
import { AppendMessageUseCase } from './append-message.use-case';

@Injectable()
export class StreamAssistantReplyUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly conversationRepository: ConversationRepository,
    private readonly appendMessageUseCase: AppendMessageUseCase,
    private readonly queryAgentByIdUseCase: QueryAgentByIdUseCase,
    private readonly getOrCreateDefaultUserSettingsUseCase: GetOrCreateDefaultUserSettingsUseCase,
    private readonly aiPort: AiPort,
    private readonly taskRepository: TaskRepository,
    private readonly executeTaskUseCase: ExecuteTaskUseCase,
    private readonly taskStream: TaskStreamService,
    private readonly getOrCreateUserProfileUseCase: GetOrCreateUserProfileUseCase,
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

  /**
   * Direct single-agent streaming: creates the task-less streaming path that
   * talks straight to the model via `AiPort`. Used for `kind === 'agent'`.
   */
  private async *streamForAgent(
    conversation: ConversationEntity,
    userPrompt: string,
    attachments?: Array<{ id: string; name: string; mimeType: string; size: number }>,
  ): AsyncGenerator<TextStreamPart<ToolSet>, void, unknown> {
    const agent = await this.queryAgentByIdUseCase.execute(conversation.targetId);
    if (!agent) throw new NotFoundException(`Agent ${conversation.targetId} not found`);
    const model = agent.model;
    if (!model) throw new NotFoundException(`Agent ${agent.id} has no model configured`);

    const userSettings = await this.getOrCreateDefaultUserSettingsUseCase.execute();

    const now = new Date().toISOString();
    const afterUser = await this.appendMessageUseCase.execute({
      conversationId: conversation.id,
      message: { role: 'user', content: userPrompt, attachments, createdAt: now },
    });

    const history = this.toModelMessages(afterUser.messages ?? []);
    const startedAt = Date.now();
    const result = streamText({
      model: this.aiPort.getModelInstance(model),
      ...(agent.systemPrompt ? { system: agent.systemPrompt } : {}),
      messages: history,
      temperature: agent.temperature ?? userSettings.defaultTemperature,
      maxOutputTokens: agent.maxTokens ?? userSettings.defaultMaxTokens,
      topP: agent.topP ?? userSettings.defaultTopP,
      presencePenalty: agent.presencePenalty ?? userSettings.defaultPresencePenalty,
      frequencyPenalty: agent.frequencyPenalty ?? userSettings.defaultFrequencyPenalty,
      abortSignal: AbortSignal.timeout(userSettings.defaultTimeout ?? 120_000),
    });

    let accumulated = '';
    for await (const part of result.fullStream) {
      if (part.type === 'text-delta') {
        const text = this.extractDeltaText(part);
        if (text) accumulated += text;
      }
      yield part as TextStreamPart<ToolSet>;
    }

    if (!accumulated) {
      try {
        const final = await result.text;
        if (final) {
          accumulated = final;
          yield { type: 'text-delta', text: final, textDelta: final } as unknown as TextStreamPart<ToolSet>;
        }
      } catch (err) {
        this.logger.warn(`fallback text retrieval failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    await this.persistAssistantMessage(conversation.id, accumulated, Date.now() - startedAt);
  }

  /**
   * Agency streaming: persists the task (without triggering execution),
   * arms the progress subscriber BEFORE dispatching execution, then calls
   * `executeTaskUseCase.execute()` fire-and-forget. The subscribe-before-
   * dispatch order avoids the race where fast steps emit their first
   * text-delta before the consumer is listening — `events.on()` only
   * buffers events emitted after the listener is attached.
   * The `done`/`error` terminal chunk from ExecuteTaskUseCase's finally
   * block signals end-of-stream.
   */
  private async *streamForAgency(
    conversation: ConversationEntity,
    userPrompt: string,
    attachments?: Array<{ id: string; name: string; mimeType: string; size: number }>,
  ): AsyncGenerator<TextStreamPart<ToolSet>, void, unknown> {
    const now = new Date().toISOString();
    await this.appendMessageUseCase.execute({
      conversationId: conversation.id,
      message: { role: 'user', content: userPrompt, attachments, createdAt: now },
    });

    // Persist the task row without firing execution (CreateTaskUseCase would
    // auto-execute; we need to subscribe first).
    const userProfile = await this.getOrCreateUserProfileUseCase.execute();
    const task = await this.taskRepository.create({
      type: 'agency',
      input: userPrompt,
      agencyId: conversation.targetId,
      userProfileId: userProfile.id,
    });
    if (!task) throw new NotFoundException(`Failed to create task for agency ${conversation.targetId}`);

    // 1) Arm the listener (events.on registers the handler synchronously)
    const progress = this.taskStream.subscribeToProgress(task.id);
    // 2) Kick execution (fire-and-forget; errors surface as 'error' chunk
    //    through the progress stream's finally block)
    this.executeTaskUseCase.execute(task.id).catch((err) => {
      this.logger.error(`executeTaskUseCase.execute failed for ${task.id}: ${err instanceof Error ? err.message : String(err)}`);
    });

    const startedAt = Date.now();
    let accumulated = '';
    let erroredWith: string | null = null;

    for await (const chunk of progress) {
      if (chunk.type === 'done') break;
      if (chunk.type === 'error') {
        erroredWith = chunk.text ?? 'Agency execution failed';
        break;
      }
      if (chunk.type === 'text-delta' && chunk.text) {
        accumulated += chunk.text;
        yield { type: 'text-delta', text: chunk.text, textDelta: chunk.text } as unknown as TextStreamPart<ToolSet>;
      }
    }

    if (erroredWith) {
      // Persist whatever partial text we captured so the transcript isn't empty.
      if (accumulated) await this.persistAssistantMessage(conversation.id, accumulated, Date.now() - startedAt);
      throw new Error(erroredWith);
    }

    await this.persistAssistantMessage(conversation.id, accumulated, Date.now() - startedAt);
  }

  private async persistAssistantMessage(conversationId: string, accumulated: string, durationMs: number): Promise<void> {
    if (!accumulated) {
      this.logger.warn(`[stream:empty] conversation=${conversationId} returned empty response`);
      return;
    }
    await this.appendMessageUseCase.execute({
      conversationId,
      message: {
        role: 'assistant',
        content: accumulated,
        durationMs,
        createdAt: new Date().toISOString(),
      },
    });
  }

  private extractDeltaText(part: unknown): string {
    return (
      (part as { text?: string }).text ??
      (part as { textDelta?: string }).textDelta ??
      (part as { delta?: string }).delta ??
      ''
    );
  }

  private toModelMessages(history: ConversationMessage[]): ModelMessage[] {
    return history
      .filter((m) => m.role === 'user' || m.role === 'assistant' || m.role === 'system')
      .map(
        (m) =>
          ({
            role: m.role === 'tool' ? 'assistant' : m.role,
            content: m.content,
          }) as ModelMessage,
      );
  }
}
