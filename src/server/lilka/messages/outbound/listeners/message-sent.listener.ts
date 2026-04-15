import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { PinoLogger } from 'nestjs-pino';
import { MessageEntity } from '../../domain/entities/message.entity';
import { MessagesRepository } from '../../domain/repositories/messages.repository';
import type { ParsedUserPrompt } from '../../domain/types/parsed-user-prompt.type';

export type MessageUserSentPayload = {
  taskId: string;
  prompt: ParsedUserPrompt[];
};

export type MessageAssistantSentPayload = {
  taskId: string;
  content: string;
};

/**
 * Persists messages produced by the send flow. Bridging the framework-level
 * `@nestjs/event-emitter` binding lives in the outbound layer so the domain
 * services and use-cases remain decoupled from persistence side effects.
 */
@Injectable()
export class MessageSentListener {
  constructor(
    private readonly logger: PinoLogger,
    private readonly repository: MessagesRepository,
  ) {
    this.logger.setContext(MessageSentListener.name);
  }

  @OnEvent('message.user-sent')
  async handleUserSent(payload: MessageUserSentPayload): Promise<void> {
    this.logger.info(`Persisting user message for task ${payload.taskId}`);
    const content = payload.prompt
      .map((part) => (part.type === 'text' ? part.text : part.url))
      .join(' ');
    const draft = this.repository.createMessageDraft({
      role: 'user',
      content,
      task: { id: payload.taskId } as MessageEntity['task'],
    });
    await this.repository.saveMessage(draft);
  }

  @OnEvent('message.assistant-sent')
  async handleAssistantSent(payload: MessageAssistantSentPayload): Promise<void> {
    this.logger.info(`Persisting assistant message for task ${payload.taskId}`);
    const draft = this.repository.createMessageDraft({
      role: 'assistant',
      content: payload.content,
      task: { id: payload.taskId } as MessageEntity['task'],
    });
    await this.repository.saveMessage(draft);
  }
}
