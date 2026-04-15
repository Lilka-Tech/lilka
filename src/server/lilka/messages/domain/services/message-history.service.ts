import { Injectable } from '@nestjs/common';
import { MessageEntity } from '../entities/message.entity';
import { MessagesRepository } from '../repositories/messages.repository';
import { ParsedUserPrompt } from '../types/parsed-user-prompt.type';
import { PinoLogger } from 'nestjs-pino';

@Injectable()
export class MessageHistoryService {
  constructor(private readonly logger: PinoLogger, private readonly messagesRepository: MessagesRepository) {
    this.logger.setContext(MessageHistoryService.name);}

  async getMessageHistory(taskId: string): Promise<MessageEntity[]> {
    this.logger.info(`Fetching history for task: ${taskId}`);
    return this.messagesRepository.findHistoryByTaskId(taskId);
  }

  async saveUserPrompt(prompt: ParsedUserPrompt[], taskId: string): Promise<MessageEntity> {
    return this.messagesRepository.saveMessage(
      this.messagesRepository.createMessageDraft({
        role: 'user',
        content: prompt.map((part) => (part.type === 'text' ? part.text : part.url)).join(' '),
        task: { id: taskId } as MessageEntity['task'],
      }),
    );
  }

  async saveAssistantResponse(taskId: string, content: string): Promise<void> {
    await this.messagesRepository.saveMessage(
      this.messagesRepository.createMessageDraft({
        role: 'assistant',
        content,
        task: { id: taskId } as MessageEntity['task'],
      }),
    );
  }
}
