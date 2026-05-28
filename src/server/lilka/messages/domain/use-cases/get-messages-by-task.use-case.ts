import type { UUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { MessageEntity } from '../entities/message.entity';
import { MessagesRepository } from '../repositories/messages.repository';

@Injectable()
export class GetMessagesByTaskUseCase {
  constructor(
    private readonly messagesRepository: MessagesRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(taskId: UUID): Promise<MessageEntity[]> {
    this.logger.info(`Querying task message history: ${JSON.stringify({ taskId })}`);
    const messages = await this.messagesRepository.findHistoryByTaskId(taskId);
    this.logger.info(`Found task message history: ${JSON.stringify({ taskId, messages: messages.length })}`);
    return messages;
  }
}
