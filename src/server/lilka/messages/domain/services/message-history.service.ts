import { Injectable, Logger } from '@nestjs/common';
import { MessageEntity } from '../entities/message.entity';
import { MessagesRepository } from '../repositories/messages.repository';
import { ParsedUserPrompt } from '../types/parsed-user-prompt.type';

@Injectable()
export class MessageHistoryService {
  private readonly logger = new Logger(MessageHistoryService.name);

  constructor(private readonly messagesRepository: MessagesRepository) {}

  async getMessageHistory(taskId: string): Promise<MessageEntity[]> {
    this.logger.log(`Fetching history for task: ${taskId}`);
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
