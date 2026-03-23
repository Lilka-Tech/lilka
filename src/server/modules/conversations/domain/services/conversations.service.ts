import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CreateConversationInput } from '../../inbound/dtos/conversations.dtos';
import { ConversationEntity } from '../entities/conversation.entity';

@Injectable()
export class ConversationsService {
  constructor(
    @InjectRepository(ConversationEntity)
    private readonly repository: Repository<ConversationEntity>,
  ) {}

  async queryConversations(): Promise<ConversationEntity[]> {
    return this.repository.find({ relations: ['messages'] });
  }

  async queryConversationById(id: string): Promise<ConversationEntity | null> {
    return this.repository.findOne({
      where: { id },
      relations: ['messages'],
    });
  }

  async createConversation(_data: CreateConversationInput): Promise<ConversationEntity> {
    const conversation = this.repository.create({});
    return this.repository.save(conversation);
  }
}
