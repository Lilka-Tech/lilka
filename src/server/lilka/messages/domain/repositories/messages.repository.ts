import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { MessageEntity } from '../entities/message.entity';

@Injectable()
export class MessagesRepository {
  private readonly logger = new Logger(MessagesRepository.name);

  constructor(
    @InjectRepository(MessageEntity)
    private readonly messageRepo: Repository<MessageEntity>,
  ) {}

  // ----- Messages -----

  async findById(id: string): Promise<MessageEntity | null> {
    this.logger.log(`Fetching message by id: ${id}`);
    return this.messageRepo.findOne({ where: { id } });
  }

  async findHistoryByTaskId(taskId: string): Promise<MessageEntity[]> {
    this.logger.log(`Fetching history for task: ${taskId}`);
    return this.messageRepo.find({
      where: { task: { id: taskId } },
      order: { createdAt: 'ASC' },
    });
  }

  createMessageDraft(data: Partial<MessageEntity>): MessageEntity {
    return this.messageRepo.create(data);
  }

  async saveMessage(message: MessageEntity): Promise<MessageEntity> {
    this.logger.log(`Saving message: ${message.id || 'new'}`);
    return this.messageRepo.save(message);
  }

  async updateMessageContent(id: string, content: string): Promise<void> {
    this.logger.log(`Updating content for message: ${id}`);
    await this.messageRepo.update(id, { content });
  }
}
