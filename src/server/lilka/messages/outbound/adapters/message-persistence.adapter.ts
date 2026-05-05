import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { MessagePersistenceContract } from '../../domain/contracts/message-persistence.contract';
import type { ParsedUserPrompt } from '../../domain/dtos/messages.dto';
import { MessageEntity } from '../../domain/entities/message.entity';
import { MessagesRepository } from '../../domain/repositories/messages.repository';

@Injectable()
export class MessagePersistenceAdapter implements MessagePersistenceContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly repository: MessagesRepository,
  ) {}

  async persistUserMessage(taskId: string, prompt: ParsedUserPrompt[]): Promise<void> {
    this.logger.info(`Persisting user message for task ${taskId}`);
    const content = prompt.map((part) => (part.type === 'text' ? part.text : part.url)).join(' ');
    const draft = this.repository.createMessageDraft({
      role: 'user',
      content,
      task: { id: taskId } as MessageEntity['task'],
    });
    await this.repository.saveMessage(draft);
    this.logger.info(`completed`);
  }

  async persistAssistantMessage(taskId: string, content: string): Promise<void> {
    this.logger.info(`Persisting assistant message for task ${taskId}`);
    const draft = this.repository.createMessageDraft({
      role: 'assistant',
      content,
      task: { id: taskId } as MessageEntity['task'],
    });
    await this.repository.saveMessage(draft);
    this.logger.info(`completed`);
  }
}
