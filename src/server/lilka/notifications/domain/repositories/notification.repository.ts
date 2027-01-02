import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Raw, Repository } from 'typeorm';
import { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import type { NotificationType } from '@/server/shared/enums/notifications/notification-type.enum';
import { resolvePrivateMemoryPrincipal } from '@/server/shared/helpers/private-memory-principal.helper';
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

  private async resolvePrincipal(): Promise<string | null> {
    const settings = this.repository.manager?.connection.hasMetadata(UserSettingsEntity)
      ? await this.repository.manager.getRepository(UserSettingsEntity).findOne({ where: {} })
      : null;
    return settings ? resolvePrivateMemoryPrincipal(settings) : null;
  }

  private visibleMetadataSql(column: string): string {
    return `(${column} IS NULL OR (json_extract(${column}, '$.memoryPrincipalId') IS NULL AND COALESCE(json_extract(${column}, '$.engineOwner.type'), '') != 'user') OR COALESCE(json_extract(${column}, '$.memoryPrincipalId'), CASE WHEN json_extract(${column}, '$.engineOwner.type') = 'user' THEN json_extract(${column}, '$.engineOwner.id') END) = :notificationPrincipal)`;
  }

  private async visibleMetadata() {
    const principal = await this.resolvePrincipal();
    return Raw((column) => this.visibleMetadataSql(column), { notificationPrincipal: principal });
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

  async markConversationAsRead(conversationId: string): Promise<void> {
    const principal = await this.resolvePrincipal();
    await runSerializedRepositoryWrite(this.repository, () =>
      this.repository
        .createQueryBuilder()
        .update(NotificationEntity)
        .set({ read: true })
        .where('read = :read', { read: false })
        .andWhere("json_extract(metadata, '$.conversationId') = :conversationId", { conversationId })
        .andWhere(this.visibleMetadataSql('metadata'), { notificationPrincipal: principal })
        .execute(),
    );
  }

  async existsByRunIdAndType(runId: string, type: NotificationType): Promise<boolean> {
    const count = await this.repository
      .createQueryBuilder('notification')
      .where('notification.type = :type', { type })
      .andWhere("json_extract(notification.metadata, '$.runId') = :runId", { runId })
      .getCount();
    return count > 0;
  }

  async countUnread(): Promise<number> {
    return this.repository.count({ where: { read: false, metadata: await this.visibleMetadata() } });
  }

  async countUnreadByProject(): Promise<Array<{ projectId: string; count: number }>> {
    const principal = await this.resolvePrincipal();
    const rows = await this.repository
      .createQueryBuilder('notification')
      .select("json_extract(notification.metadata, '$.projectId')", 'projectId')
      .addSelect('COUNT(*)', 'count')
      .where('notification.read = :read', { read: false })
      .andWhere("json_extract(notification.metadata, '$.projectId') IS NOT NULL")
      .andWhere("json_extract(notification.metadata, '$.projectId') != ''")
      .andWhere(this.visibleMetadataSql('notification.metadata'), { notificationPrincipal: principal })
      .groupBy("json_extract(notification.metadata, '$.projectId')")
      .getRawMany<{ projectId: string; count: string | number }>();

    return rows
      .filter((row) => typeof row.projectId === 'string' && row.projectId.trim().length > 0)
      .map((row) => ({ projectId: row.projectId, count: Number(row.count) || 0 }));
  }
}
