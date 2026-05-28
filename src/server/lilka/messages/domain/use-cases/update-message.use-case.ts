import type { UUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { DeepPartial } from 'typeorm';
import type { MessageEntity } from '../entities/message.entity';
import { MessagesRepository } from '../repositories/messages.repository';

@Injectable()
export class UpdateMessageUseCase {
  constructor(
    private readonly messagesRepository: MessagesRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute({ id, ...data }: DeepPartial<MessageEntity> & { id: UUID }): Promise<MessageEntity> {
    this.logger.info(`Updating message: ${JSON.stringify({ id })}`);

    const message = await this.messagesRepository.updateMessage(id, data);

    this.logger.info(`Updated message: ${JSON.stringify({ id: message.id })}`);

    return message;
  }
}
