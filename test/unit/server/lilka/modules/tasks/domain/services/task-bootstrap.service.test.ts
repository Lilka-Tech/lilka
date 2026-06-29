import { describe, expect, it } from 'bun:test';
import { TaskBootstrapService } from '@/server/lilka/tasks/domain/services/task-bootstrap.service';
import { TASK_INTERRUPTED_BY_RESTART_MESSAGE } from '@/server/lilka/tasks/domain/services/task-orphan.helper';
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

  it('marks partially progressed running tasks as failed with restart guidance', async () => {
    const task = {
      id: 'task-progress',
      status: TaskStatus.RUNNING,
      output: null,
      completedStepIds: ['step-1'],
      stepExecutions: [{ stepId: 'step-2', stepName: 'Review', status: 'running', input: 'x' }],
    };

    let updatedOutput: string | null = null;
    const repo = {
      findByStatus: async (status: TaskStatus) => (status === TaskStatus.RUNNING ? [task] : []),
      resetForRetry: async () => undefined,
      update: async (payload: { output?: string | null }) => {
        updatedOutput = payload.output ?? null;
        return task;
      },
      findById: async () => ({ ...task, status: TaskStatus.FAILED, output: updatedOutput }),
    };
    const executeTaskUseCase = { execute: async () => undefined };
    const published: Array<Record<string, unknown>> = [];
    const liveEvents = {
      publishTask: () => undefined,
      publish: (_taskId: string, event: Record<string, unknown>) => {
        published.push(event);
      },
    };

    const service = new TaskBootstrapService(createPinoLoggerMock() as any, repo as any, liveEvents as any, executeTaskUseCase as any);
    await service.onApplicationBootstrap();

    expect(updatedOutput).toBe(TASK_INTERRUPTED_BY_RESTART_MESSAGE);
    expect(published.some((event) => event.error === TASK_INTERRUPTED_BY_RESTART_MESSAGE)).toBe(true);
  });
});
