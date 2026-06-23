import { Injectable } from '@nestjs/common';
import { NotificationRepository } from '../repositories/notification.repository';

@Injectable()
export class MarkAllNotificationsReadUseCase {
  constructor(private readonly repository: NotificationRepository) {}

  async execute(): Promise<void> {
    await this.repository.markAllAsRead();
  }
}
