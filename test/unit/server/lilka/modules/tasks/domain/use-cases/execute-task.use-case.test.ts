import { describe, expect, it } from 'bun:test';
import { TaskAbortRegistryService } from '@/server/lilka/tasks/domain/services/task-abort-registry.service';
import { ExecuteTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/execute-task.use-case';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const abortRegistry = {
  register: () => new AbortController(),
  abort: () => {},
  unregister: () => {},
};

describe('ExecuteTaskUseCase', () => {
  it('does not execute non-pending tasks', async () => {
    let executeCalled = false;

    const useCase = new ExecuteTaskUseCase(
      createPinoLoggerMock() as any,
      {
        findById: async () => ({ id: 't-1', status: 'completed', agency: { id: 'a-1' } }),
        save: async () => {
          executeCalled = true;
        },
        updateExecutionState: async () => {
          executeCalled = true;
        },
      } as any,
      {
        generateStream: async function* () {
          yield { type: 'text-delta', textDelta: '' } as any;
          return '';
        },
      } as any,
      {
        queryAgencyById: async () => [
          {
            id: 'a-1',
            steps: [],
          },
          null,
        ],
      } as any,
      { publish: () => {} } as any,
      abortRegistry as any,
      { publish: () => {}, publishChunk: () => {} } as any,
      { serialize: () => null } as any,
    );

    await useCase.execute('t-1');
    expect(executeCalled).toBe(false);
  });

  it('persists final output when task completes', async () => {
    const task = {
      id: 't-1',
      status: 'pending',
      output: null,
      agencyId: 'a-1',
      agency: { id: 'a-1' },
    } as any;
    const persistedStates: Array<{ status: string; output: string | null }> = [];

    const useCase = new ExecuteTaskUseCase(
      createPinoLoggerMock() as any,
      {
        findById: async () => ({ ...task }),
        updateExecutionState: async (_id: string, status: string, output?: string | null) => {
          task.status = status as any;
          task.output = output ?? null;
          persistedStates.push({ status, output: output ?? null });
        },
        update: async () => {},
        updateExecutionMetrics: async () => {},
        resetForRetry: async () => {},
      } as any,
      {
        generateStream: async function* () {
          yield { type: 'text-delta', textDelta: 'Hello' } as any;
          return 'Hello World!';
        },
      } as any,
      {
        queryAgencyById: async () => [
          {
            id: 'a-1',
            steps: [{ id: 's-1', order: 0, agent: { id: 'agent-1' } }],
          },
          null,
        ],
      } as any,
      { publish: () => {} } as any,
      abortRegistry as any,
      { publish: () => {}, publishChunk: () => {} } as any,
      { serialize: () => null } as any,
    );

    await useCase.execute(task.id);

    expect(persistedStates).toContainEqual({ status: 'completed', output: 'Hello World!' });
  });

  it('iterates agency steps calling messageService.generateStream per step', async () => {
    const task = {
      id: 't-1',
      status: 'pending',
      input: 'initial input',
      output: null,
      agencyId: 'a-1',
      agency: { id: 'a-1' },
    } as any;

    const streamCalls: any[] = [];
    const publishedChunks: any[] = [];

    const useCase = new ExecuteTaskUseCase(
      createPinoLoggerMock() as any,
      {
        findById: async () => ({ ...task }),
        updateExecutionState: async (_id: string, status: string, output?: string | null) => {
          task.status = status as any;
          task.output = output ?? null;
        },
        update: async () => {},
        updateExecutionMetrics: async () => {},
        resetForRetry: async () => {},
      } as any,
      {
        generateStream: async function* (input: any) {
          streamCalls.push(input);
          yield { type: 'text-delta', textDelta: 'chunk' } as any;
          return `output-from-${input.agentId}`;
        },
      } as any,
      {
        queryAgencyById: async () => [
          {
            id: 'a-1',
            steps: [
              { id: 's-1', order: 0, agent: { id: 'agent-1' } },
              { id: 's-2', order: 1, agent: { id: 'agent-2' } },
            ],
          },
          null,
        ],
      } as any,
      { publish: () => {} } as any,
      abortRegistry as any,
      {
        publish: () => {},
        publishChunk: (chunk: any) => publishedChunks.push(chunk),
      } as any,
      { serialize: () => null } as any,
    );

    await useCase.execute(task.id);

    expect(streamCalls).toHaveLength(2);
    expect(streamCalls[0].agentId).toBe('agent-1');
    expect(streamCalls[0].taskId).toBe('t-1');
    expect(streamCalls[1].agentId).toBe('agent-2');
    expect(streamCalls[1].taskId).toBe('t-1');
    // Second step receives output of first step as input
    expect(streamCalls[1].userPrompt).toBe('output-from-agent-1');
    expect(task.output).toBe('output-from-agent-2');
  });

  it('returns to the configured step when a quality gate fails', async () => {
    const task = {
      id: 't-1',
      status: 'pending',
      input: 'initial input',
      output: null,
      agencyId: 'a-1',
      agency: { id: 'a-1' },
    } as any;

    const streamCalls: any[] = [];
    const publishedChunks: any[] = [];
    let reviewAttempts = 0;

    const useCase = new ExecuteTaskUseCase(
      createPinoLoggerMock() as any,
      {
        findById: async () => ({ ...task }),
        update: async (input: any) => {
          if (input.stepId) task.stepId = input.stepId;
          if (input.completedStepIds) task.completedStepIds = input.completedStepIds;
        },
        updateExecutionState: async (_id: string, status: string, output?: string | null) => {
          task.status = status as any;
          task.output = output ?? null;
        },
        updateExecutionMetrics: async () => {},
      } as any,
      {
        generateStream: async function* (input: any) {
          streamCalls.push(input);
          if (input.agentId === 'review-agent') {
            reviewAttempts += 1;
            const verdict = reviewAttempts === 1 ? 'REVIEW_STATUS: FAIL\nVolte para o plan.' : 'REVIEW_STATUS: PASS\nAprovado.';
            yield { type: 'text-delta', textDelta: verdict } as any;
            return verdict;
          }
          const output = `${input.agentId}:${streamCalls.length}`;
          yield { type: 'text-delta', textDelta: output } as any;
          return output;
        },
      } as any,
      {
        queryAgencyById: async () => [
          {
            id: 'a-1',
            steps: [
              { id: 'spec', name: 'Spec', order: 0, agent: { id: 'spec-agent' } },
              { id: 'plan', name: 'Plan', order: 1, agent: { id: 'plan-agent' } },
              { id: 'impl', name: 'Implement', order: 2, agent: { id: 'impl-agent' } },
              { id: 'test', name: 'Test', order: 3, agent: { id: 'test-agent' } },
              {
                id: 'review',
                name: 'Review',
                order: 4,
                agent: { id: 'review-agent' },
                isQualityGate: true,
                returnToStepId: 'plan',
                maxRetries: 2,
              },
            ],
          },
          null,
        ],
      } as any,
      { publish: () => {} } as any,
      abortRegistry as any,
      {
        publish: () => {},
        publishChunk: (chunk: any) => publishedChunks.push(chunk),
      } as any,
      {
        serialize: (taskId: string, chunk: any) => (chunk.type === 'text-delta' ? { taskId, type: 'text-delta', text: chunk.textDelta } : null),
      } as any,
    );

    await useCase.execute(task.id);

    expect(streamCalls.map((call) => call.agentId)).toEqual([
      'spec-agent',
      'plan-agent',
      'impl-agent',
      'test-agent',
      'review-agent',
      'plan-agent',
      'impl-agent',
      'test-agent',
      'review-agent',
    ]);
    expect(streamCalls[5].userPrompt).toContain('Volte para o plan.');
    expect(publishedChunks.some((chunk) => chunk.type === 'quality-gate-result' && chunk.passed === false && chunk.returnToStepId === 'plan')).toBe(true);
    expect(publishedChunks.some((chunk) => chunk.type === 'quality-gate-result' && chunk.passed === true)).toBe(true);
    expect(task.output).toContain('REVIEW_STATUS: PASS');
  });

  it('bypasses a quality gate after max retries and records the bypass in the final output', async () => {
    const task = {
      id: 't-1',
      status: 'pending',
      input: 'initial input',
      output: null,
      agencyId: 'a-1',
      agency: { id: 'a-1' },
      stepExecutions: [],
    } as any;

    const streamCalls: any[] = [];
    const publishedChunks: any[] = [];

    const useCase = new ExecuteTaskUseCase(
      createPinoLoggerMock() as any,
      {
        findById: async () => ({ ...task }),
        update: async (input: any) => {
          if (input.stepId) task.stepId = input.stepId;
          if (input.completedStepIds) task.completedStepIds = input.completedStepIds;
          if (input.stepExecutions) task.stepExecutions = input.stepExecutions;
        },
        updateExecutionState: async (_id: string, status: string, output?: string | null) => {
          task.status = status as any;
          task.output = output ?? null;
        },
        updateExecutionMetrics: async () => {},
      } as any,
      {
        generateStream: async function* (input: any) {
          streamCalls.push(input);
          if (input.agentId === 'review-agent') {
            const verdict = JSON.stringify({ passed: false, feedback: 'Ainda nao atende a condicao.' });
            yield { type: 'text-delta', textDelta: verdict } as any;
            return verdict;
          }
          if (input.agentId === 'final-agent') {
            yield { type: 'text-delta', textDelta: 'FINAL OK' } as any;
            return 'FINAL OK';
          }
          const output = `plan:${streamCalls.length}`;
          yield { type: 'text-delta', textDelta: output } as any;
          return output;
        },
      } as any,
      {
        queryAgencyById: async () => [
          {
            id: 'a-1',
            steps: [
              { id: 'plan', name: 'Plan', order: 0, agent: { id: 'plan-agent', name: 'Plan Agent' } },
              {
                id: 'review',
                name: 'Review Gate',
                order: 1,
                agent: { id: 'review-agent', name: 'Review Agent' },
                isQualityGate: true,
                returnToStepId: 'plan',
                maxRetries: 3,
              },
              { id: 'final', name: 'Final', order: 2, agent: { id: 'final-agent', name: 'Final Agent' } },
            ],
          },
          null,
        ],
      } as any,
      { publish: () => {} } as any,
      abortRegistry as any,
      {
        publish: () => {},
        publishChunk: (chunk: any) => publishedChunks.push(chunk),
      } as any,
      {
        serialize: (taskId: string, chunk: any) => (chunk.type === 'text-delta' ? { taskId, type: 'text-delta', text: chunk.textDelta } : null),
      } as any,
    );

    await useCase.execute(task.id);

    expect(task.status).toBe('completed');
    expect(streamCalls.map((call) => call.agentId)).toEqual([
      'plan-agent',
      'review-agent',
      'plan-agent',
      'review-agent',
      'plan-agent',
      'review-agent',
      'final-agent',
    ]);
    expect(streamCalls[6].userPrompt).toContain('liberada por bypass');
    expect(task.output).toContain('FINAL OK');
    expect(task.output).toContain('Bypass de condição aplicado');
    expect(task.output).toContain('Review Gate: falhou 3/3 tentativa(s)');
    expect(publishedChunks.filter((chunk) => chunk.type === 'quality-gate-result' && chunk.passed === false)).toHaveLength(3);
    expect(task.stepExecutions.find((record: any) => record.stepId === 'review')?.attempt).toBe(3);
    expect(task.stepExecutions.find((record: any) => record.stepId === 'final')?.output).toContain('Bypass de condição aplicado');
  });

  it('emits task.updated event when status changes during execution', async () => {
    const task = { id: 't-1', status: 'pending', output: null, agencyId: 'a-1', agency: { id: 'a-1' } } as any;
    const emittedEvents: string[] = [];

    const useCase = new ExecuteTaskUseCase(
      createPinoLoggerMock() as any,
      {
        findById: async () => ({ ...task }),
        updateExecutionState: async (_id: string, status: string, output?: string | null) => {
          task.status = status as any;
          task.output = output ?? null;
        },
        update: async () => {},
        updateExecutionMetrics: async () => {},
      } as any,
      {
        generateStream: async function* () {
          yield { type: 'text-delta', textDelta: 'Hi' } as any;
          return 'Hi';
        },
      } as any,
      {
        queryAgencyById: async () => [
          {
            id: 'a-1',
            steps: [{ id: 's-1', order: 0, agent: { id: 'agent-1' } }],
          },
          null,
        ],
      } as any,
      {
        publish: (event: string) => {
          emittedEvents.push(event);
        },
      } as any,
      abortRegistry as any,
      { publish: () => {}, publishChunk: () => {} } as any,
      { serialize: () => null } as any,
    );

    await useCase.execute(task.id);
    expect(emittedEvents).toContain('task.updated');
    expect(emittedEvents).toContain('task.completed');
  });

  it('fails the task when the hard execution timeout aborts a stuck stream', async () => {
    const task = { id: 't-1', status: 'pending', input: 'initial input', output: null, agencyId: 'a-1', agency: { id: 'a-1' } } as any;
    const registry = new TaskAbortRegistryService(createPinoLoggerMock() as any);
    const shortTimeoutRegistry = {
      register: (taskId: string) => registry.register(taskId, 5),
      abort: (taskId: string) => registry.abort(taskId),
      unregister: (taskId: string) => registry.unregister(taskId),
      isTimedOut: (taskId: string) => registry.isTimedOut(taskId),
    };
    const terminalChunks: any[] = [];

    const useCase = new ExecuteTaskUseCase(
      createPinoLoggerMock() as any,
      {
        findById: async () => ({ ...task }),
        updateExecutionState: async (_id: string, status: string, output?: string | null) => {
          task.status = status as any;
          task.output = output ?? null;
        },
        update: async () => {},
        updateExecutionMetrics: async () => {},
      } as any,
      {
        generateStream: async function* () {
          await new Promise(() => {});
          return '';
        },
      } as any,
      {
        queryAgencyById: async () => [
          {
            id: 'a-1',
            steps: [{ id: 's-1', order: 0, agent: { id: 'agent-1' } }],
          },
          null,
        ],
      } as any,
      { publish: () => {} } as any,
      shortTimeoutRegistry as any,
      { publish: () => {}, publishChunk: (chunk: any) => terminalChunks.push(chunk) } as any,
      { serialize: () => null } as any,
    );

    await useCase.execute(task.id);

    expect(task.status).toBe('failed');
    expect(terminalChunks).toContainEqual({ taskId: task.id, type: 'error', text: 'Task execution timed out' });
  });
});
