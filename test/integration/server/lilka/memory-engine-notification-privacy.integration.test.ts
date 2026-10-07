import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { NotificationEntity } from '@/server/lilka/notifications/domain/entities/notification.entity';
import { NotificationRepository } from '@/server/lilka/notifications/domain/repositories/notification.repository';
import { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import { NotificationType } from '@/server/shared/enums/notifications/notification-type.enum';

it('isolates current and legacy USER engine notifications across account switches, counts and bulk writes', async () => {
  const db = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [NotificationEntity, UserSettingsEntity], synchronize: true }).initialize();
  try {
    const settings = db.getRepository(UserSettingsEntity);
    const identity = await settings.save(settings.create({ activeAccountId: 'account-a' }));
    const raw = db.getRepository(NotificationEntity);
    const notices = new NotificationRepository(raw, { info() {} } as never);
    const publicNotice = await notices.create({ type: NotificationType.TASK_COMPLETED, title: 'Public project event' });
    const a = await notices.create({ type: NotificationType.IMPROVEMENT_PROPOSAL, title: 'Private engine A', metadata: { memoryPrincipalId: 'account-a' } });
    const legacyA = await notices.create({
      type: NotificationType.IMPROVEMENT_PROPOSAL,
      title: 'Legacy private A',
      metadata: { engineOwner: { type: 'user', id: 'account-a' }, evaluation: { report: { privatePrompt: 'A secret' } } },
    });
    const b = await notices.create({ type: NotificationType.IMPROVEMENT_PROPOSAL, title: 'Private engine B', metadata: { memoryPrincipalId: 'account-b' } });
    const legacyB = await notices.create({
      type: NotificationType.IMPROVEMENT_PROPOSAL,
      title: 'Legacy private B',
      metadata: { engineOwner: { type: 'user', id: 'account-b' }, evaluation: { report: { privatePrompt: 'B secret' } } },
    });
    expect((await notices.findAll()).map((row) => row.id).sort()).toEqual([publicNotice.id, a.id, legacyA.id].sort());
    expect(await notices.countUnread()).toBe(3);
    await notices.markAsRead(b.id);
    expect((await raw.findOneByOrFail({ id: b.id })).read).toBe(false);
    await notices.markAllAsRead();
    expect(await notices.countUnread()).toBe(0);
    expect((await raw.findOneByOrFail({ id: legacyB.id })).read).toBe(false);
    await settings.update(identity.id, { activeAccountId: 'account-b' });
    const visibleB = await notices.findAll();
    expect(visibleB.map((row) => row.id).sort()).toEqual([publicNotice.id, b.id, legacyB.id].sort());
    expect(JSON.stringify(visibleB)).not.toContain('A secret');
    expect(await notices.countUnread()).toBe(2);
    await notices.markAllAsRead();
    expect(await notices.countUnread()).toBe(0);
    await settings.update(identity.id, { activeAccountId: null });
    const offline = await notices.create({
      type: NotificationType.IMPROVEMENT_PROPOSAL,
      title: 'Offline private',
      metadata: { memoryPrincipalId: identity.id },
    });
    expect((await notices.findAll({ unreadOnly: true })).map((row) => row.id)).toEqual([offline.id]);
    await settings.update(identity.id, { activeAccountId: 'account-a' });
    expect(await notices.countUnread()).toBe(0);
    await notices.markAsRead(offline.id);
    expect((await raw.findOneByOrFail({ id: offline.id })).read).toBe(false);
  } finally {
    await db.destroy();
  }
});
