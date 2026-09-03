import { describe, expect, it } from 'bun:test';
import { StepStateManager } from '@/server/lilka/tasks/domain/services/step-state-manager.service';
import { TaskExecutionEventMapper } from '@/server/lilka/tasks/domain/services/task-execution-event-mapper.service';
import { TaskProgressPublisher } from '@/server/lilka/tasks/domain/services/task-progress-publisher.service';
import type { ExecutableAgencyStep, ExecutionRuntime } from '@/server/lilka/tasks/domain/use-cases/types';

const step: ExecutableAgencyStep = { id: 'step-1', name: 'Draft', agent: { id: 'agent-1', name: 'Agent' } } as any;
const abortRegistry = { isTimedOut: () => false, refreshTimeout: () => {} } as any;

function createRuntime(persist: ExecutionRuntime['persist']): ExecutionRuntime {
  return {
    task: { id: 'task-1' } as any,
    usage: { tokensIn: 0, tokensOut: 0, costUsd: null },
    abortSignal: new AbortController().signal,
    abortTask: () => {},
    completedStepIds: new Set(),
    stepExecutions: [],
    attemptsByStep: new Map(),
    persist,
    agencyStack: [],
    invocationPath: [],
    messageService: {} as any,
  };
}

describe('StepStateManager', () => {
  it('persists the completed step to the task row before publishing step-done live', async () => {
    const order: string[] = [];
    const liveEvents = { publish: () => order.push('publish'), publishTask: () => {} };
    const manager = new StepStateManager(new TaskProgressPublisher(liveEvents as any, new TaskExecutionEventMapper()), abortRegistry);
    const runtime = createRuntime(async () => {
      order.push('persist');
      return null;
    });

    await manager.completeStep(runtime, step, 'input', 'output', 1);

    expect(order).toEqual(['persist', 'publish']);
  });

  it('does not publish step-done when the task row fails to persist', async () => {
    const published: unknown[] = [];
    const liveEvents = { publish: (_taskId: string, event: unknown) => published.push(event), publishTask: () => {} };
    const manager = new StepStateManager(new TaskProgressPublisher(liveEvents as any, new TaskExecutionEventMapper()), abortRegistry);
    const runtime = createRuntime(async () => {
      throw new Error('db unavailable');
    });

    await expect(manager.completeStep(runtime, step, 'input', 'output', 1)).rejects.toThrow('db unavailable');
    expect(published).toHaveLength(0);
  });
});
