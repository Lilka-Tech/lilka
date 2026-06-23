import { Injectable } from '@nestjs/common';
import { NotificationRepository } from '../repositories/notification.repository';

@Injectable()
export class CountUnreadNotificationsUseCase {
  constructor(private readonly repository: NotificationRepository) {}

  async execute(): Promise<number> {
    return this.repository.countUnread();
  }
}
