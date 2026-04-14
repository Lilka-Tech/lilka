import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { MessageEntity } from '../entities/message.entity';
import { MessagesRepository } from '../repositories/messages.repository';

export interface UpdateMessageInput {
  messageId: string;
  content: string;
}

@Injectable()
export class UpdateMessageUseCase {
  constructor(
    private readonly messagesRepository: MessagesRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(input: UpdateMessageInput): Promise<MessageEntity | null> {
    this.logger.info(`Updating message ${input.messageId}`);
    await this.messagesRepository.updateMessageContent(input.messageId, input.content);
    return this.messagesRepository.findById(input.messageId);
  }
}
