import { describe, expect, it, mock } from 'bun:test';
import { CountUnreadNotificationsUseCase } from '@/server/lilka/notifications/domain/use-cases/count-unread-notifications.use-case';

describe('CountUnreadNotificationsUseCase', () => {
  it('returns the count from the repository', async () => {
    const repository = { countUnread: mock(() => Promise.resolve(5)) } as any;
    const useCase = new CountUnreadNotificationsUseCase(repository);

    const result = await useCase.execute();

    expect(repository.countUnread).toHaveBeenCalled();
    expect(result).toBe(5);
  });
});
