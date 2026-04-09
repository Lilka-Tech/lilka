import { describe, expect, it } from 'bun:test';
import { TaskDependencyService } from '@/server/modules/lilka/tasks/domain/services/task-dependency.service';

describe('TaskDependencyService', () => {
  it('handles step completed event gracefully when task not found', async () => {
    const service = new TaskDependencyService(
      { findById: async () => null } as any,
      { executeSafely: () => {} } as any,
      { publish: () => {} } as any,
    );

    await service.onStepCompleted({ taskId: 'nonexistent', stepId: 'step-1' });
  });

  it('handles task completed event', async () => {
    let tryRunCalled = false;

    const service = new TaskDependencyService(
      {
        findByStatus: async () => {
          tryRunCalled = true;
          return [];
        },
      } as any,
      { executeSafely: () => {} } as any,
      { publish: () => {} } as any,
    );

    await service.onTaskCompleted();
    expect(tryRunCalled).toBe(true);
  });
});
