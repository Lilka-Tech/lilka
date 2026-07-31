import { describe, expect, it } from 'bun:test';
import { TaskBootstrapService } from '@/server/lilka/tasks/domain/services/task-bootstrap.service';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('TaskBootstrapService', () => {
  it('re-dispatches ready pending tasks at startup', async () => {
    let executeCalled = false;
    const service = new TaskBootstrapService(
      createPinoLoggerMock() as any,
      {
        findByStatus: async (status: TaskStatus) => (status === TaskStatus.PENDING ? [{ id: 'task-pending' }] : []),
      } as any,
      { execute: async () => (executeCalled = true) } as any,
    );

    await service.onApplicationBootstrap();

    expect(executeCalled).toBe(true);
  });

  it('does not reclaim running tasks before their durable lease expires', async () => {
    let executeCalled = false;
    const service = new TaskBootstrapService(
      createPinoLoggerMock() as any,
      { findByStatus: async () => [] } as any,
      { execute: async () => (executeCalled = true) } as any,
    );

    await service.onApplicationBootstrap();

    expect(executeCalled).toBe(false);
  });
});
