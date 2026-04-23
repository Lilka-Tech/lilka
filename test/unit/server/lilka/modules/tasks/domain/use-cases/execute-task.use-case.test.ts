import { describe, expect, it } from 'bun:test';
import { ExecuteTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/execute-task.use-case';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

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
      { publish: () => {}, publishChunk: () => {} } as any,
      { serialize: () => null } as any,
    );

    await useCase.execute(task.id);
    expect(emittedEvents).toContain('task.updated');
    expect(emittedEvents).toContain('task.completed');
  });
});
