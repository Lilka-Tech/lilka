import { Injectable } from '@nestjs/common';
import type { NotificationEntity } from '../entities/notification.entity';
import { NotificationRepository } from '../repositories/notification.repository';

@Injectable()
export class QueryNotificationsUseCase {
  constructor(private readonly repository: NotificationRepository) {}

  async execute(opts?: { unreadOnly?: boolean; limit?: number }): Promise<NotificationEntity[]> {
    return this.repository.findAll(opts);
  }
}
