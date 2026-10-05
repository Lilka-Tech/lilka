import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Raw, Repository } from 'typeorm';
import { resolvePrivateMemoryPrincipal } from '@/server/lilka/memories/domain/services/private-memory-principal';
import { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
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

  private async visibleMetadata() {
    const settings = this.repository.manager?.connection.hasMetadata(UserSettingsEntity)
      ? await this.repository.manager.getRepository(UserSettingsEntity).findOne({ where: {} })
      : null;
    const principal = settings ? resolvePrivateMemoryPrincipal(settings) : null;
    return Raw(
      (column) =>
        `(${column} IS NULL OR (json_extract(${column}, '$.memoryPrincipalId') IS NULL AND COALESCE(json_extract(${column}, '$.engineOwner.type'), '') != 'user') OR COALESCE(json_extract(${column}, '$.memoryPrincipalId'), CASE WHEN json_extract(${column}, '$.engineOwner.type') = 'user' THEN json_extract(${column}, '$.engineOwner.id') END) = :notificationPrincipal)`,
      { notificationPrincipal: principal },
    );
  }

  async findAll(opts?: { unreadOnly?: boolean; limit?: number }): Promise<NotificationEntity[]> {
    return this.repository.find({
      where: { ...(opts?.unreadOnly ? { read: false } : {}), metadata: await this.visibleMetadata() },
      order: { createdAt: 'DESC' },
      take: opts?.limit,
    });
  }

  async markAsRead(id: string): Promise<void> {
    const metadata = await this.visibleMetadata();
    await runSerializedRepositoryWrite(this.repository, () => this.repository.update({ id, metadata }, { read: true }));
  }

  async markAllAsRead(): Promise<void> {
    const metadata = await this.visibleMetadata();
    await runSerializedRepositoryWrite(this.repository, () => this.repository.update({ read: false, metadata }, { read: true }));
  }

  async countUnread(): Promise<number> {
    return this.repository.count({ where: { read: false, metadata: await this.visibleMetadata() } });
  }
}
