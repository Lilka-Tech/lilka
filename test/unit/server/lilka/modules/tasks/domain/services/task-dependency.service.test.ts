import { describe, expect, it } from 'bun:test';
import { TaskDependencyService } from '@/server/lilka/tasks/domain/services/task-dependency.service';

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
    );

    const readyTaskIds = await service.tryRunPending();
    expect(tryRunCalled).toBe(true);
    expect(readyTaskIds).toEqual([]);
  });

  it('returns a dependent task when its target step is completed', async () => {
    const service = new TaskDependencyService(
      createPinoLoggerMock() as any,
      {
        findByStatus: async () => [{ id: 'dependent', dependsOnTaskId: 'source', targetStepId: 'step-2' }],
        findById: async () => ({ id: 'source', status: 'running' as any, completedStepIds: ['step-1', 'step-2'] }),
      } as any,
    );

    const readyTaskIds = await service.tryRunPending();
    expect(readyTaskIds).toEqual(['dependent']);
  });

  it('does not return a step-dependent task just because the source task completed a different step', async () => {
    const service = new TaskDependencyService(
      createPinoLoggerMock() as any,
      {
        findByStatus: async () => [{ id: 'dependent', dependsOnTaskId: 'source', targetStepId: 'step-2' }],
        findById: async () => ({ id: 'source', status: 'completed', completedStepIds: ['step-1'] }),
      } as any,
    );

    const readyTaskIds = await service.tryRunPending();
    expect(readyTaskIds).toEqual([]);
  });
});
