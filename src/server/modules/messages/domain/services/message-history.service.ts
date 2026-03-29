import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ConversationEntity } from '@/server/modules/conversations/domain/entities/conversation.entity';
import { ParsedUserPrompt } from '../../outbound/types/ai-settings.type';
import { MessageEntity } from '../entities/message.entity';

@Injectable()
export class MessageHistoryService {
  constructor(
    @InjectRepository(MessageEntity)
    private readonly messageRepository: Repository<MessageEntity>,
    @InjectRepository(ConversationEntity)
    private readonly conversationRepository: Repository<ConversationEntity>,
  ) {}

  async ensureConversationExists(conversationId: string): Promise<void> {
    const existing = await this.conversationRepository.findOne({ where: { id: conversationId } });
    if (!existing) {
      await this.conversationRepository.save(
        this.conversationRepository.create({ id: conversationId } as ConversationEntity),
      );
    }
  }

  async getMessageHistory(conversationId: string): Promise<MessageEntity[]> {
    return this.messageRepository.find({
      where: { conversation: { id: conversationId } },
      order: { createdAt: 'ASC' },
    });
  }

  async saveUserPrompt(
    prompt: ParsedUserPrompt[],
    conversationId: string,
  ): Promise<MessageEntity> {
    return this.messageRepository.save(
      this.messageRepository.create({
        role: 'user',
        content: prompt.map((part) => (part.type === 'text' ? part.text : part.url)).join(' '),
        conversation: { id: conversationId } as unknown as MessageEntity['conversation'],
      }),
    );
  }

  async saveAssistantResponse(conversationId: string, content: string): Promise<void> {
    await this.messageRepository.save(
      this.messageRepository.create({
        role: 'assistant',
        content,
        conversation: { id: conversationId } as unknown as MessageEntity['conversation'],
      }),
    );
  }
}
