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

  it('delegates markConversationAsRead, reportActiveContext, and queryProjectActivity', async () => {
    const markConversationRead = { execute: mock(() => Promise.resolve()) };
    const queryProjectActivity = {
      execute: mock(() =>
        Promise.resolve({
          unreadTotal: 2,
          projects: [{ projectId: 'proj-tw', runningConversations: 1, runningTasks: 0, unreadCount: 2 }],
        }),
      ),
    };
    const activeContext = { update: mock(() => undefined) };
    const router = new NotificationRouter(
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      markConversationRead as any,
      queryProjectActivity as any,
      activeContext as any,
    );

    expect(await router.markConversationAsRead({ conversationId: 'conv-1' })).toEqual({ success: true });
    expect(markConversationRead.execute).toHaveBeenCalledWith('conv-1');

    expect(await router.reportActiveContext({ projectId: 'proj-lilka', conversationId: 'conv-2', focused: true })).toEqual({ success: true });
    expect(activeContext.update).toHaveBeenCalledWith({ projectId: 'proj-lilka', conversationId: 'conv-2', focused: true });

    expect(await router.queryProjectActivity()).toEqual({
      unreadTotal: 2,
      projects: [{ projectId: 'proj-tw', runningConversations: 1, runningTasks: 0, unreadCount: 2 }],
    });
  });
});
