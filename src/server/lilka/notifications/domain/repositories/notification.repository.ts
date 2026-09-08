import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import type { NotificationType } from '@/server/shared/enums/notifications/notification-type.enum';
import { runSerializedRepositoryWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { NotificationEntity } from '../entities/notification.entity';

@Injectable()
export class NotificationRepository {
  constructor(
    @InjectRepository(NotificationEntity)
    private readonly repository: Repository<NotificationEntity>,
    @InjectPinoLogger(NotificationRepository.name)
    private readonly logger: PinoLogger,
  ) {}

  async create(data: {
    type: NotificationType;
    title: string;
    description?: string | null;
    metadata?: Record<string, unknown> | null;
  }): Promise<NotificationEntity> {
    this.logger.info(`Creating notification: ${data.title}`);
    return runSerializedRepositoryWrite(this.repository, () => this.repository.save(this.repository.create(data)));
  }

  async findAll(opts?: { unreadOnly?: boolean; limit?: number }): Promise<NotificationEntity[]> {
    return this.repository.find({
      where: opts?.unreadOnly ? { read: false } : undefined,
      order: { createdAt: 'DESC' },
      take: opts?.limit,
    });
  }

  async markAsRead(id: string): Promise<void> {
    await runSerializedRepositoryWrite(this.repository, () => this.repository.update(id, { read: true }));
  }

  async markAllAsRead(): Promise<void> {
    await runSerializedRepositoryWrite(this.repository, () => this.repository.update({ read: false }, { read: true }));
  }

  async countUnread(): Promise<number> {
    return this.repository.count({ where: { read: false } });
  }
}
