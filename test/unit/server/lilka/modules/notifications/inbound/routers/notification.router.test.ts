import { describe, expect, it, mock } from 'bun:test';
import { NotificationRouter } from '@/server/lilka/notifications/inbound/routers/notification.router';

describe('NotificationRouter', () => {
  it('delegates queryNotifications to QueryNotificationsUseCase', async () => {
    const notifications = [{ id: 'n-1', title: 'Test' }];
    const queryUseCase = { execute: mock(() => Promise.resolve(notifications)) };
    const router = new NotificationRouter(queryUseCase as any, {} as any, {} as any, {} as any, {} as any, {} as any);

    const result = await router.queryNotifications({ unreadOnly: true });

    expect(queryUseCase.execute).toHaveBeenCalledWith({ unreadOnly: true });
    expect(result).toEqual(notifications);
  });

  it('delegates countUnread to CountUnreadNotificationsUseCase', async () => {
    const countUseCase = { execute: mock(() => Promise.resolve(3)) };
    const router = new NotificationRouter({} as any, countUseCase as any, {} as any, {} as any, {} as any, {} as any);

    const result = await router.countUnread();

    expect(countUseCase.execute).toHaveBeenCalled();
    expect(result).toEqual({ count: 3 });
  });

  it('delegates markAsRead to MarkNotificationReadUseCase', async () => {
    const markReadUseCase = { execute: mock(() => Promise.resolve()) };
    const router = new NotificationRouter({} as any, {} as any, markReadUseCase as any, {} as any, {} as any, {} as any);

    const result = await router.markAsRead({ id: 'n-1' });

    expect(markReadUseCase.execute).toHaveBeenCalledWith('n-1');
    expect(result).toEqual({ success: true });
  });

  it('delegates markAllAsRead to MarkAllNotificationsReadUseCase', async () => {
    const markAllUseCase = { execute: mock(() => Promise.resolve()) };
    const router = new NotificationRouter({} as any, {} as any, {} as any, markAllUseCase as any, {} as any, {} as any);

    const result = await router.markAllAsRead();

    expect(markAllUseCase.execute).toHaveBeenCalled();
    expect(result).toEqual({ success: true });
  });
});
