import { describe, expect, it, mock } from 'bun:test';
import { CreateNotificationUseCase } from '@/server/lilka/notifications/domain/use-cases/create-notification.use-case';
import { NotificationType } from '@/server/shared/enums/notifications/notification-type.enum';

describe('CreateNotificationUseCase', () => {
  it('creates a notification when the type is enabled in preferences', async () => {
    const created = { id: 'n-1', title: 'Done', type: NotificationType.TASK_COMPLETED };
    const repository = { create: mock(() => Promise.resolve(created)) } as any;
    const getPreferences = {
      execute: mock(() => Promise.resolve({ taskCompleted: true, taskFailed: true, boardTaskAwaiting: true, improvementProposal: true, triggerFailed: true })),
    } as any;
    const useCase = new CreateNotificationUseCase(repository, getPreferences);

    const result = await useCase.execute({ type: NotificationType.TASK_COMPLETED, title: 'Done' });

    expect(repository.create).toHaveBeenCalledWith({ type: NotificationType.TASK_COMPLETED, title: 'Done' });
    expect(result).toEqual(created);
  });

  it('returns null when the notification type is disabled', async () => {
    const repository = { create: mock(() => Promise.resolve(null)) } as any;
    const getPreferences = {
      execute: mock(() => Promise.resolve({ taskCompleted: false, taskFailed: true, boardTaskAwaiting: true, improvementProposal: true, triggerFailed: true })),
    } as any;
    const useCase = new CreateNotificationUseCase(repository, getPreferences);

    const result = await useCase.execute({ type: NotificationType.TASK_COMPLETED, title: 'Done' });

    expect(repository.create).not.toHaveBeenCalled();
    expect(result).toBeNull();
  });
});
