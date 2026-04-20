import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { type ModelMessage, streamText, type TextStreamPart, type ToolSet } from 'ai';
import { PinoLogger } from 'nestjs-pino';
import { QueryAgentByIdUseCase } from '@/server/lilka/agents/domain/use-cases/query-agent-by-id.use-case';
import { GetOrCreateDefaultUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case';
import { AiPort } from '@/server/shared/ports/ai.port';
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
  ) {
    this.logger.setContext(StreamAssistantReplyUseCase.name);
  }

  async *execute(input: StreamAssistantReplyInput): AsyncGenerator<TextStreamPart<ToolSet>, void, unknown> {
    this.logger.info(`input=${JSON.stringify({ conversationId: input.conversationId })}`);

    const conversation = await this.conversationRepository.findById(input.conversationId);
    if (!conversation) {
      throw new NotFoundException(`Conversation ${input.conversationId} not found`);
    }

    // Agency-kind conversations are not wired to the streaming pipeline yet.
    // Fail loudly so the UI can show a real error instead of hanging.
    if (conversation.kind !== 'agent') {
      throw new BadRequestException(`Streaming is only supported for agent conversations (got kind=${conversation.kind})`);
    }

    const agent = await this.queryAgentByIdUseCase.execute(conversation.targetId);
    if (!agent) {
      throw new NotFoundException(`Agent ${conversation.targetId} not found`);
    }
    const model = agent.model;
    if (!model) {
      throw new NotFoundException(`Agent ${agent.id} has no model configured`);
    }

    const userSettings = await this.getOrCreateDefaultUserSettingsUseCase.execute();

    const now = new Date().toISOString();
    const userMessage: ConversationMessage = {
      role: 'user',
      content: input.userPrompt,
      createdAt: now,
    };
    const afterUser = await this.appendMessageUseCase.execute({
      conversationId: conversation.id,
      message: userMessage,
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
        const text =
          (part as unknown as { text?: string; textDelta?: string; delta?: string }).text ??
          (part as unknown as { textDelta?: string }).textDelta ??
          (part as unknown as { delta?: string }).delta ??
          '';
        if (text) accumulated += text;
      }
      yield part as TextStreamPart<ToolSet>;
    }

    // `streamText` may buffer the full text on `.text` while never emitting
    // a `text-delta` (e.g. some providers only expose the final message).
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

    if (accumulated) {
      await this.appendMessageUseCase.execute({
        conversationId: conversation.id,
        message: {
          role: 'assistant',
          content: accumulated,
          durationMs: Date.now() - startedAt,
          createdAt: new Date().toISOString(),
        },
      });
    } else {
      this.logger.warn(`[stream:empty] conversation=${conversation.id} agent="${agent.name}" returned empty response`);
    }

    this.logger.info(`completed accumulated_len=${accumulated.length}`);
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
