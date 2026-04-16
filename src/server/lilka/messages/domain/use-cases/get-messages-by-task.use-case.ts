import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { MessageEntity } from '../entities/message.entity';
import { MessageHistoryService } from '../services/message-history.service';

@Injectable()
export class GetMessagesByTaskUseCase {
  constructor(
    private readonly historyService: MessageHistoryService,
    private readonly logger: PinoLogger,
  ) {}

  async execute(taskId: string): Promise<MessageEntity[]> {
    this.logger.info(`input=${JSON.stringify({ taskId })}`);
    try {
      const messages = await this.historyService.getMessageHistory(taskId);
      this.logger.info(`completed`);
      return messages;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
