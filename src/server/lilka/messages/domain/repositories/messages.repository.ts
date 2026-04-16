import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { MessageEntity } from '../entities/message.entity';

@Injectable()
export class MessagesRepository {
  constructor(
    private readonly logger: PinoLogger,
    @InjectRepository(MessageEntity)
    private readonly messageRepo: Repository<MessageEntity>,
  ) {}

  // ----- Messages -----

  async findById(id: string): Promise<MessageEntity | null> {
    this.logger.info(`input=${id}`);
    const result = this.messageRepo.findOne({ where: { id: id as string } });
    this.logger.info('completed');
    return result;
  }

  async findHistoryByTaskId(taskId: string): Promise<MessageEntity[]> {
    this.logger.info(`input=${taskId}`);
    const result = this.messageRepo.find({
      where: { task: { id: taskId as string } },
      order: { createdAt: 'ASC' },
    });
    this.logger.info('completed');
    return result;
  }

  createMessageDraft(data: Partial<MessageEntity>): MessageEntity {
    this.logger.info(`input=${JSON.stringify(data)}`);
    const result = this.messageRepo.create(data);
    this.logger.info('completed');
    return result;
  }

  async saveMessage(message: MessageEntity): Promise<MessageEntity> {
    this.logger.info(`input=${message.id || 'new'}`);
    const result = this.messageRepo.save(message);
    this.logger.info('completed');
    return result;
  }

  async updateMessageContent(id: string, content: string): Promise<void> {
    this.logger.info(`input=${JSON.stringify({ id, content })}`);
    await this.messageRepo.update(id as string, { content });
    this.logger.info('completed');
  }
}
