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

  async execute(taskId: string): Promise<MessageEntity[]> {
    this.logger.info(`input=${JSON.stringify({ taskId })}`);
    try {
      const messages = await this.messagesRepository.findHistoryByTaskId(taskId);
      this.logger.info(`completed`);
      return messages;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
