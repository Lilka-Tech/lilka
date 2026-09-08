import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { NotificationEntity } from '@/server/lilka/notifications/domain/entities/notification.entity';
import { NotificationRepository } from '@/server/lilka/notifications/domain/repositories/notification.repository';
import { NotificationType } from '@/server/shared/enums/notifications/notification-type.enum';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

it('queues notification persistence behind a concurrent curator transaction', async () => {
  const db = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [NotificationEntity], synchronize: true }).initialize();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let entered!: () => void;
  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const events: string[] = [];
  let held: Promise<void> | undefined;
  let notice: Promise<NotificationEntity> | undefined;
  try {
    held = runSerializedTransaction(db, async () => {
      entered();
      await gate;
      events.push('transaction');
    });
    await started;
    const repository = db.getRepository(NotificationEntity);
    const save = repository.save.bind(repository);
    repository.save = (async (value: any) => {
      events.push('notification');
      return save(value);
    }) as any;
    const notifications = new NotificationRepository(repository, { info() {} } as any);
    notice = notifications.create({ type: NotificationType.AGENCY_COMPLETED, title: 'Synthetic curator completed' });
    await new Promise((resolve) => setImmediate(resolve));
    expect(events).toEqual([]);
    release();
    await held;
    const result = await notice;
    expect(events).toEqual(['transaction', 'notification']);
    await notifications.markAsRead(result.id);
    expect(await notifications.countUnread()).toBe(0);
    expect(await repository.count()).toBe(1);
  } finally {
    release();
    await Promise.allSettled([held, notice]);
    await db.destroy();
  }
});
