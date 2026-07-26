import { describe, expect, it } from 'bun:test';
import { TaskBootstrapService } from '@/server/lilka/tasks/domain/services/task-bootstrap.service';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('TaskBootstrapService', () => {
  it('auto-resumes fresh running tasks after restart instead of failing them', async () => {
    const task = {
      id: 'task-fresh',
      status: TaskStatus.RUNNING,
      output: null,
      stepExecutions: [],
      completedStepIds: [],
    };

    let resetCalled = false;
    let executeCalled = false;
    const repo = {
      findByStatus: async (status: TaskStatus) => (status === TaskStatus.RUNNING ? [task] : []),
      resetForRetry: async () => {
        resetCalled = true;
      },
      prepareForResume: async () => undefined,
      findById: async () => task,
      update: async () => undefined,
    };
    const executeTaskUseCase = {
      execute: async () => {
        executeCalled = true;
      },
    };
    const liveEvents = { publishTask: () => undefined, publish: () => undefined };

    const service = new TaskBootstrapService(createPinoLoggerMock() as any, repo as any, liveEvents as any, executeTaskUseCase as any);
    await service.onApplicationBootstrap();

    expect(resetCalled).toBe(true);
    expect(executeCalled).toBe(true);
  });

  it('resumes partially progressed running tasks after restart instead of failing them', async () => {
    const task = {
      id: 'task-progress',
      status: TaskStatus.RUNNING,
      output: null,
      completedStepIds: ['step-1'],
      stepExecutions: [{ stepId: 'step-2', stepName: 'Review', status: 'running', input: 'x' }],
    };

    let prepareCalled = false;
    let executeCalled = false;
    const repo = {
      findByStatus: async (status: TaskStatus) => (status === TaskStatus.RUNNING ? [task] : []),
      resetForRetry: async () => undefined,
      prepareForResume: async () => {
        prepareCalled = true;
      },
      update: async () => undefined,
      findById: async () => task,
    };
    const executeTaskUseCase = {
      execute: async () => {
        executeCalled = true;
      },
    };
    const liveEvents = { publishTask: () => undefined, publish: () => undefined };

    const service = new TaskBootstrapService(createPinoLoggerMock() as any, repo as any, liveEvents as any, executeTaskUseCase as any);
    await service.onApplicationBootstrap();

    expect(prepareCalled).toBe(true);
    expect(executeCalled).toBe(true);
  });
});
