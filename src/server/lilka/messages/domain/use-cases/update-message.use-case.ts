import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { DeepPartial } from 'typeorm';
import type { UUID } from '@/server/shared/types/uuid';
import type { MessageEntity } from '../entities/message.entity';
import { MessagesRepository } from '../repositories/messages.repository';

@Injectable()
export class UpdateMessageUseCase {
  constructor(
    private readonly messagesRepository: MessagesRepository,
    @InjectPinoLogger(UpdateMessageUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute({ id, ...data }: DeepPartial<MessageEntity> & { id: UUID }): Promise<MessageEntity> {
    this.logger.info(`Updating message: ${JSON.stringify({ id })}`);
    const message = await this.messagesRepository.updateMessage(id, data);
    this.logger.info(`Updated message: ${JSON.stringify({ id: message.id })}`);
    return message;
  }
}
