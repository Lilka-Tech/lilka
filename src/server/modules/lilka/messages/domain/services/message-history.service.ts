import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ParsedUserPrompt } from '../../outbound/types/ai-settings.type';
import { MessageEntity } from '../entities/message.entity';

@Injectable()
export class MessageHistoryService {
  constructor(
    @InjectRepository(MessageEntity)
    private readonly messageRepository: Repository<MessageEntity>,
  ) {}

  async getMessageHistory(taskId: string): Promise<MessageEntity[]> {
    return this.messageRepository.find({
      where: { task: { id: taskId } },
      order: { createdAt: 'ASC' },
    });
  }

  async saveUserPrompt(
    prompt: ParsedUserPrompt[],
    taskId: string,
  ): Promise<MessageEntity> {
    return this.messageRepository.save(
      this.messageRepository.create({
        role: 'user',
        content: prompt.map((part) => (part.type === 'text' ? part.text : part.url)).join(' '),
        task: { id: taskId } as unknown as MessageEntity['task'],
      }),
    );
  }

  async saveAssistantResponse(taskId: string, content: string): Promise<void> {
    await this.messageRepository.save(
      this.messageRepository.create({
        role: 'assistant',
        content,
        task: { id: taskId } as unknown as MessageEntity['task'],
      }),
    );
  }
}
