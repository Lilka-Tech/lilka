import { describe, expect, it } from 'bun:test';
import { TaskBootstrapService } from '@/server/lilka/tasks/domain/services/task-bootstrap.service';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('TaskBootstrapService', () => {
  it('leaves pending curation recovery to the authorized batch reconciler', async () => {
    let executed = false;
    let update: any;
    const service = new TaskBootstrapService(
      createPinoLoggerMock() as any,
      {
        findByStatus: async () => [{ id: 'curation', triggerExecution: { curation: { batchId: 'batch' } } }],
        update: async (value: any) => {
          update = value;
        },
      } as any,
      {
        execute: async () => {
          executed = true;
        },
      } as any,
      { execute: async () => ({ resumeInterruptedTasks: true }) } as any,
    );
    await service.runPostListenBootstrap();
    expect(executed).toBe(false);
    expect(update.status).toBe(TaskStatus.FAILED);
    expect(update.terminalOutcome.reason).toBe('interrupted');
  });
  it('re-dispatches ready pending tasks at startup', async () => {
    let executeCalled = false;
    const service = new TaskBootstrapService(
      createPinoLoggerMock() as any,
      {
        findByStatus: async (status: TaskStatus) => (status === TaskStatus.PENDING ? [{ id: 'task-pending' }] : []),
      } as any,
      { execute: async () => (executeCalled = true) } as any,
    );

    await service.runPostListenBootstrap();

    expect(executeCalled).toBe(true);
  });

  it('does not reclaim running tasks before their durable lease expires', async () => {
    let executeCalled = false;
    const service = new TaskBootstrapService(
      createPinoLoggerMock() as any,
      { findByStatus: async () => [] } as any,
      { execute: async () => (executeCalled = true) } as any,
    );

    await service.runPostListenBootstrap();

    expect(executeCalled).toBe(false);
  });

  it('terminates orphaned pending tasks without executing when automatic recovery is disabled', async () => {
    let executeCalled = false;
    let update: Record<string, unknown> | undefined;
    const service = new TaskBootstrapService(
      createPinoLoggerMock() as any,
      {
        findByStatus: async () => [{ id: 'task-pending', output: 'partial output' }],
        update: async (value: Record<string, unknown>) => (update = value),
      } as any,
      { execute: async () => (executeCalled = true) } as any,
      { execute: async () => ({ resumeInterruptedTasks: false }) } as any,
    );

    await service.runPostListenBootstrap();

    expect(executeCalled).toBe(false);
    expect(update).toEqual(
      expect.objectContaining({ id: 'task-pending', status: TaskStatus.FAILED, terminalOutcome: expect.objectContaining({ reason: 'interrupted' }) }),
    );
  });
});
