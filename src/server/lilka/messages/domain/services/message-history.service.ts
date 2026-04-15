import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { MessageEntity } from '../entities/message.entity';
import { MessagesRepository } from '../repositories/messages.repository';

@Injectable()
export class MessageHistoryService {
  constructor(
    private readonly logger: PinoLogger,
    private readonly messagesRepository: MessagesRepository,
  ) {
    this.logger.setContext(MessageHistoryService.name);
  }

  async getMessageHistory(taskId: string): Promise<MessageEntity[]> {
    this.logger.info(`Fetching history for task: ${taskId}`);
    return this.messagesRepository.findHistoryByTaskId(taskId);
  }
}
