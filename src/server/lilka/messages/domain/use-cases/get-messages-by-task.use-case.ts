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
    this.logger.info(`Getting messages for task ${taskId}`);
    return this.historyService.getMessageHistory(taskId);
  }
}
