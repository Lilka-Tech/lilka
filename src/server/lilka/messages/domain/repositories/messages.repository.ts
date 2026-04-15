import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { MessageEntity } from '../entities/message.entity';
import { PinoLogger } from 'nestjs-pino';

@Injectable()
export class MessagesRepository {
  constructor(
    private readonly logger: PinoLogger,
    @InjectRepository(MessageEntity)
    private readonly messageRepo: Repository<MessageEntity>,
  ) {
    this.logger.setContext(MessagesRepository.name);
  }

  // ----- Messages -----

  async findById(id: string): Promise<MessageEntity | null> {
    this.logger.info(`Fetching message by id: ${id}`);
    return this.messageRepo.findOne({ where: { id: id as string } });
  }

  async findHistoryByTaskId(taskId: string): Promise<MessageEntity[]> {
    this.logger.info(`Fetching history for task: ${taskId}`);
    return this.messageRepo.find({
      where: { task: { id: taskId as string } },
      order: { createdAt: 'ASC' },
    });
  }

  createMessageDraft(data: Partial<MessageEntity>): MessageEntity {
    return this.messageRepo.create(data);
  }

  async saveMessage(message: MessageEntity): Promise<MessageEntity> {
    this.logger.info(`Saving message: ${message.id || 'new'}`);
    return this.messageRepo.save(message);
  }

  async updateMessageContent(id: string, content: string): Promise<void> {
    this.logger.info(`Updating content for message: ${id}`);
    await this.messageRepo.update(id as string, { content });
  }
}
