import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { UpdateMessageInput } from '../dtos/messages.dto';
import { MessageEntity } from '../entities/message.entity';
import { MessagesRepository } from '../repositories/messages.repository';

export type { UpdateMessageInput };

@Injectable()
export class UpdateMessageUseCase {
  constructor(
    private readonly messagesRepository: MessagesRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(input: UpdateMessageInput): Promise<MessageEntity | null> {
    this.logger.info(`input=${JSON.stringify({ messageId: input.messageId })}`);
    try {
      await this.messagesRepository.updateMessageContent(input.messageId, input.content);
      const result = await this.messagesRepository.findById(input.messageId);
      this.logger.info(`completed`);
      return result;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
