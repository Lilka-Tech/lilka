import { describe, expect, it } from 'bun:test';
import { TaskDependencyService } from '@/server/lilka/tasks/domain/services/task-dependency.service';
import { TaskCompletedListener } from '@/server/lilka/tasks/outbound/listeners/task-completed.listener';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('TaskDependencyService', () => {
  it('runs pending tasks when triggered', async () => {
    let tryRunCalled = false;

    const service = new TaskDependencyService(
      createPinoLoggerMock() as any,
      {
        findByStatus: async () => {
          tryRunCalled = true;
          return [];
        },
      } as any,
      { execute: async () => {} } as any,
    );

    await service.tryRunPending();
    expect(tryRunCalled).toBe(true);
  });

  it('is invoked by TaskCompletedListener on task.completed event', async () => {
    let tryRunCalled = false;

    const service = new TaskDependencyService(
      createPinoLoggerMock() as any,
      {
        findByStatus: async () => {
          tryRunCalled = true;
          return [];
        },
      } as any,
      { execute: async () => {} } as any,
    );

    const listener = new TaskCompletedListener(service);
    await listener.handle();
    expect(tryRunCalled).toBe(true);
  });

  it('is invoked by TaskCompletedListener on task.updated event', async () => {
    let tryRunCalled = false;

    const service = new TaskDependencyService(
      createPinoLoggerMock() as any,
      {
        findByStatus: async () => {
          tryRunCalled = true;
          return [];
        },
      } as any,
      { execute: async () => {} } as any,
    );

    const listener = new TaskCompletedListener(service);
    await listener.handleUpdated();
    expect(tryRunCalled).toBe(true);
  });

  it('runs a dependent task when its target step is completed', async () => {
    const executed: string[] = [];
    const service = new TaskDependencyService(
      createPinoLoggerMock() as any,
      {
        findByStatus: async () => [{ id: 'dependent', dependsOnTaskId: 'source', targetStepId: 'step-2' }],
        findById: async () => ({ id: 'source', status: 'running', completedStepIds: ['step-1', 'step-2'] }),
      } as any,
      { execute: async (id: string) => executed.push(id) } as any,
    );

    await service.tryRunPending();
    expect(executed).toEqual(['dependent']);
  });

  it('does not run a step-dependent task just because the source task completed a different step', async () => {
    const executed: string[] = [];
    const service = new TaskDependencyService(
      createPinoLoggerMock() as any,
      {
        findByStatus: async () => [{ id: 'dependent', dependsOnTaskId: 'source', targetStepId: 'step-2' }],
        findById: async () => ({ id: 'source', status: 'completed', completedStepIds: ['step-1'] }),
      } as any,
      { execute: async (id: string) => executed.push(id) } as any,
    );

    await service.tryRunPending();
    expect(executed).toEqual([]);
  });
});
