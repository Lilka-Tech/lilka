import { describe, expect, it } from 'bun:test';
import { TaskDependencyService } from '@/server/lilka/tasks/domain/services/task-dependency.service';
import { TaskCompletedListener } from '@/server/lilka/tasks/outbound/listeners/task-completed.listener';

describe('TaskDependencyService', () => {
  it('runs pending tasks when triggered', async () => {
    let tryRunCalled = false;

    const service = new TaskDependencyService(
      {
        findByStatus: async () => {
          tryRunCalled = true;
          return [];
        },
      } as any,
      { executeSafely: () => {} } as any,
    );

    await service.tryRunPending();
    expect(tryRunCalled).toBe(true);
  });

  it('is invoked by TaskCompletedListener on task.completed event', async () => {
    let tryRunCalled = false;

    const service = new TaskDependencyService(
      {
        findByStatus: async () => {
          tryRunCalled = true;
          return [];
        },
      } as any,
      { executeSafely: () => {} } as any,
    );

    const listener = new TaskCompletedListener(service);
    await listener.handle();
    expect(tryRunCalled).toBe(true);
  });
});
