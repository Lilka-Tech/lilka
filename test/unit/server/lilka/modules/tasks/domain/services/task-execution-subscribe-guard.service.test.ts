import { describe, expect, it } from 'bun:test';
import { TaskExecutionSubscribeGuardService } from '@/server/lilka/tasks/domain/services/task-execution-subscribe-guard.service';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('TaskExecutionSubscribeGuardService', () => {
  it('fails orphaned running tasks without an active executor', async () => {
    const task = {
      id: 'task-1',
      status: TaskStatus.RUNNING,
      output: null,
      stepExecutions: [{ stepId: 'step-3', stepName: 'Review', status: 'running', input: 'x' }],
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:05.000Z'),
    };

    const repo = {
      findById: async () => task,
      update: async () => undefined,
    };
    const abortRegistry = { isActive: () => false };
    const liveEvents = { publishTask: () => undefined, publish: () => undefined };

    const service = new TaskExecutionSubscribeGuardService(createPinoLoggerMock() as any, repo as any, abortRegistry as any, liveEvents as any);

    const prepared = await service.prepare('task-1');

    expect(prepared.continueLive).toBe(false);
    expect(prepared.replay).toHaveLength(1);
    expect(prepared.replay[0].type).toBe('error');
    expect(prepared.replay[0].kind).toBe('task.failed');
  });

  it('replays terminal event for completed tasks without live subscription', async () => {
    const task = {
      id: 'task-2',
      status: TaskStatus.COMPLETED,
      output: 'done',
      stepExecutions: [],
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:10.000Z'),
    };

    const repo = { findById: async () => task };
    const abortRegistry = { isActive: () => false };
    const liveEvents = { publishTask: () => undefined, publish: () => undefined };

    const service = new TaskExecutionSubscribeGuardService(createPinoLoggerMock() as any, repo as any, abortRegistry as any, liveEvents as any);

    const prepared = await service.prepare('task-2');

    expect(prepared.continueLive).toBe(false);
    expect(prepared.replay[0].type).toBe('done');
    expect(prepared.replay[0].status).toBe(TaskStatus.COMPLETED);
  });

  it('allows live subscription for running tasks with active executor', async () => {
    const task = {
      id: 'task-3',
      status: TaskStatus.RUNNING,
      output: null,
      stepExecutions: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const repo = { findById: async () => task };
    const abortRegistry = { isActive: () => true };
    const liveEvents = { publishTask: () => undefined, publish: () => undefined };

    const service = new TaskExecutionSubscribeGuardService(createPinoLoggerMock() as any, repo as any, abortRegistry as any, liveEvents as any);

    const prepared = await service.prepare('task-3');

    expect(prepared.continueLive).toBe(true);
    expect(prepared.replay).toHaveLength(0);
  });
});
