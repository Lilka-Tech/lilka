import { describe, expect, it } from 'bun:test';
import { TaskExecutionSubscribeGuardService } from '@/server/lilka/tasks/domain/services/task-execution-subscribe-guard.service';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const runningTask = (heartbeatAt: Date | null) => ({
  id: 'task-1',
  status: TaskStatus.RUNNING,
  output: null,
  stepExecutions: [],
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:05.000Z'),
  executionHeartbeatAt: heartbeatAt,
});

describe('TaskExecutionSubscribeGuardService', () => {
  it('keeps a task live while its persisted lease is fresh even without a local executor', async () => {
    const service = new TaskExecutionSubscribeGuardService(
      createPinoLoggerMock() as any,
      { findById: async () => runningTask(new Date()) } as any,
      { isActive: () => false } as any,
      { isLeaseStale: () => false, recoverTask: async () => false } as any,
    );

    const prepared = await service.prepare('task-1');

    expect(prepared.continueLive).toBe(true);
    expect(prepared.replay).toHaveLength(0);
  });

  it('asks the recovery service to atomically reclaim an expired lease', async () => {
    let recovered = false;
    const service = new TaskExecutionSubscribeGuardService(
      createPinoLoggerMock() as any,
      { findById: async () => runningTask(new Date('2026-01-01T00:00:00.000Z')) } as any,
      { isActive: () => false } as any,
      {
        isLeaseStale: () => true,
        recoverTask: async () => {
          recovered = true;
          return true;
        },
      } as any,
    );

    const prepared = await service.prepare('task-1');

    expect(recovered).toBe(true);
    expect(prepared.continueLive).toBe(true);
  });

  it('replays a terminal event without opening a live subscription', async () => {
    const task = { ...runningTask(null), status: TaskStatus.COMPLETED };
    const service = new TaskExecutionSubscribeGuardService(
      createPinoLoggerMock() as any,
      { findById: async () => task } as any,
      { isActive: () => false } as any,
      { isLeaseStale: () => false, recoverTask: async () => false } as any,
    );

    const prepared = await service.prepare('task-1');

    expect(prepared.continueLive).toBe(false);
    expect(prepared.replay[0].status).toBe(TaskStatus.COMPLETED);
  });
});
