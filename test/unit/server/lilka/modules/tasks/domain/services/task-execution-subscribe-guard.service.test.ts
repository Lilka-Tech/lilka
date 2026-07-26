import { describe, expect, it } from 'bun:test';
import { TaskExecutionSubscribeGuardService } from '@/server/lilka/tasks/domain/services/task-execution-subscribe-guard.service';
import { TASK_INTERRUPTED_NO_EXECUTOR_MESSAGE } from '@/server/lilka/tasks/domain/services/task-orphan.helper';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('TaskExecutionSubscribeGuardService', () => {
  it('auto-resumes orphaned running tasks with partial progress during subscription', async () => {
    const task = {
      id: 'task-1',
      status: TaskStatus.RUNNING,
      output: null,
      stepExecutions: [{ stepId: 'step-3', stepName: 'Review', status: 'running', input: 'x' }],
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:05.000Z'),
      completedStepIds: ['step-1'],
    };

    let prepareCalled = false;
    let executeCalled = false;
    const repo = {
      findById: async () => task,
      update: async () => undefined,
      resetForRetry: async () => undefined,
      prepareForResume: async () => {
        prepareCalled = true;
      },
    };
    const abortRegistry = { isActive: () => false };
    const liveEvents = { publishTask: () => undefined, publish: () => undefined };
    const executeTaskUseCase = {
      execute: async () => {
        executeCalled = true;
      },
    };

    const service = new TaskExecutionSubscribeGuardService(
      createPinoLoggerMock() as any,
      repo as any,
      abortRegistry as any,
      liveEvents as any,
      executeTaskUseCase as any,
    );

    const prepared = await service.prepare('task-1');

    expect(prepared.continueLive).toBe(true);
    expect(prepared.replay).toHaveLength(0);
    expect(prepareCalled).toBe(true);
    expect(executeCalled).toBe(true);
  });

  it('auto-resumes fresh orphaned running tasks during subscription', async () => {
    const task = {
      id: 'task-fresh',
      status: TaskStatus.RUNNING,
      output: null,
      stepExecutions: [],
      completedStepIds: [],
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:05.000Z'),
    };

    let resetCalled = false;
    let executeCalled = false;
    const repo = {
      findById: async () => task,
      resetForRetry: async () => {
        resetCalled = true;
      },
      prepareForResume: async () => undefined,
      update: async () => undefined,
    };
    const abortRegistry = { isActive: () => false };
    const liveEvents = { publishTask: () => undefined, publish: () => undefined };
    const executeTaskUseCase = {
      execute: async () => {
        executeCalled = true;
      },
    };

    const service = new TaskExecutionSubscribeGuardService(
      createPinoLoggerMock() as any,
      repo as any,
      abortRegistry as any,
      liveEvents as any,
      executeTaskUseCase as any,
    );

    const prepared = await service.prepare('task-fresh');

    expect(resetCalled).toBe(true);
    expect(executeCalled).toBe(true);
    expect(prepared.continueLive).toBe(true);
    expect(prepared.replay).toHaveLength(0);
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
    const executeTaskUseCase = { execute: async () => undefined };

    const service = new TaskExecutionSubscribeGuardService(
      createPinoLoggerMock() as any,
      repo as any,
      abortRegistry as any,
      liveEvents as any,
      executeTaskUseCase as any,
    );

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
    const executeTaskUseCase = { execute: async () => undefined };

    const service = new TaskExecutionSubscribeGuardService(
      createPinoLoggerMock() as any,
      repo as any,
      abortRegistry as any,
      liveEvents as any,
      executeTaskUseCase as any,
    );

    const prepared = await service.prepare('task-3');

    expect(prepared.continueLive).toBe(true);
    expect(prepared.replay).toHaveLength(0);
  });
});
