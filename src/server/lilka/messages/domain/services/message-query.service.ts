import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { MessageEntity } from '../entities/message.entity';
import { MessagesRepository } from '../repositories/messages.repository';

@Injectable()
export class MessageQueryService {
  constructor(
    private readonly messagesRepository: MessagesRepository,
    @InjectPinoLogger(MessageQueryService.name)
    private readonly logger: PinoLogger,
  ) {}

  async queryTaskHistory(taskId: UUID): Promise<MessageEntity[]> {
    this.logger.debug(`input=${JSON.stringify({ taskId })}`);
    const messages = await this.messagesRepository.findHistoryByTaskId(taskId);
    this.logger.debug(`completed=${JSON.stringify({ taskId, messages: messages.length })}`);
    return messages;
  }
}
