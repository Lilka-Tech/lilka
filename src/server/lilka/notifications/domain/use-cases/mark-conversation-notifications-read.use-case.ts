import { Injectable } from '@nestjs/common';
import { NotificationRepository } from '../repositories/notification.repository';

@Injectable()
export class MarkConversationNotificationsReadUseCase {
  constructor(private readonly repository: NotificationRepository) {}

  async execute(conversationId: string): Promise<void> {
    await this.repository.markConversationAsRead(conversationId);
  }
}
