import { describe, expect, it } from 'bun:test';
import { TaskExecutionRecoveryService } from '@/server/lilka/tasks/domain/services/task-execution-recovery.service';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('TaskExecutionRecoveryService', () => {
  it('atomically requeues an expired lease, preserves completed progress, then resumes it', async () => {
    const task = {
      id: 'task-stale',
      status: TaskStatus.RUNNING,
      executionHeartbeatAt: new Date('2026-01-01T00:00:00.000Z'),
      completedStepIds: ['step-1'],
      stepExecutions: [{ stepId: 'step-2', stepName: 'Review', status: 'running', input: 'review' }],
    };
    let requeued = false;
    let prepared = false;
    let executed = false;
    const service = new TaskExecutionRecoveryService(
      createPinoLoggerMock() as any,
      {
        requeueStaleExecution: async () => (requeued = true),
        prepareForResume: async () => (prepared = true),
        resetForRetry: async () => undefined,
        findById: async () => ({ ...task, status: TaskStatus.PENDING }),
      } as any,
      { publishTask: () => undefined } as any,
      { execute: async () => (executed = true) } as any,
    );

    const recovered = await service.recoverTask(task as any, new Date('2026-01-01T00:01:00.000Z'));

    expect(recovered).toBe(true);
    expect(requeued).toBe(true);
    expect(prepared).toBe(true);
    expect(executed).toBe(true);
  });

  it('does not take over a fresh heartbeat', async () => {
    const task = { id: 'task-fresh', executionHeartbeatAt: new Date('2026-01-01T00:01:01.000Z') };
    let requeued = false;
    const service = new TaskExecutionRecoveryService(
      createPinoLoggerMock() as any,
      { requeueStaleExecution: async () => (requeued = true) } as any,
      { publishTask: () => undefined } as any,
      { execute: async () => undefined } as any,
    );

    const recovered = await service.recoverTask(task as any, new Date('2026-01-01T00:01:00.000Z'));

    expect(recovered).toBe(false);
    expect(requeued).toBe(false);
  });
});
