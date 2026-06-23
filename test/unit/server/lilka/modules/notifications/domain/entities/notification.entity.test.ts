import { describe, expect, it } from 'bun:test';
import { NotificationEntity } from '@/server/lilka/notifications/domain/entities/notification.entity';
import { NotificationType } from '@/server/shared/enums/notifications/notification-type.enum';

describe('NotificationEntity', () => {
  it('can be instantiated with all properties', () => {
    const entity = new NotificationEntity();
    entity.id = 'n-1';
    entity.type = NotificationType.TASK_COMPLETED;
    entity.title = 'Task Done';
    entity.description = 'Your task finished';
    entity.read = false;
    entity.metadata = { taskId: 't-1' };
    entity.createdAt = new Date();

    expect(entity.type).toBe(NotificationType.TASK_COMPLETED);
    expect(entity.read).toBe(false);
    expect(entity.metadata).toEqual({ taskId: 't-1' });
  });

  it('supports nullable description and metadata', () => {
    const entity = new NotificationEntity();
    entity.description = null;
    entity.metadata = null;

    expect(entity.description).toBeNull();
    expect(entity.metadata).toBeNull();
  });
});
