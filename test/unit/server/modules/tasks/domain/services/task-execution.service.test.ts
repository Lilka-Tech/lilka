import { describe, expect, it } from 'bun:test';
import { TaskExecutionService } from '@/server/modules/tasks/domain/services/task-execution.service';

describe('TaskExecutionService', () => {
  it('does not execute non-pending tasks', async () => {
    let executeCalled = false;

    const service = new TaskExecutionService(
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
        executeAgency: async function* () {
          yield { type: 'text-delta', textDelta: '' } as any;
          return '';
        },
      } as any,
      { emit: () => {} } as any,
      { publish: () => {} } as any,
    );

    await service.execute('t-1');
    expect(executeCalled).toBe(false);
  });

  it('updates task status', async () => {
    const task = { id: 't-1', status: 'pending', output: null } as any;
    let emittedEvent: any;

    const service = new TaskExecutionService(
      {
        findById: async () => ({ ...task }),
        save: async () => {},
        updateStatus: async () => {},
        updateExecutionState: async (_id: string, status: string, output?: string | null) => {
          task.status = status as any;
          task.output = output ?? null;
        },
      } as any,
      {} as any,
      {
        emit: (event: string) => {
          emittedEvent = event;
        },
      } as any,
      { publish: () => {} } as any,
    );

    await service.updateStatus(task, 'running');
    expect(task.status).toBe('running');
    expect(emittedEvent).toBe('task.updated');
  });

  it('persists final output when task completes', async () => {
    const task = { id: 't-1', status: 'pending', output: null, agency: { id: 'a-1' } } as any;
    const persistedStates: Array<{ status: string; output: string | null }> = [];

    const service = new TaskExecutionService(
      {
        findById: async () => ({ ...task }),
        updateExecutionState: async (_id: string, status: string, output?: string | null) => {
          task.status = status as any;
          task.output = output ?? null;
          persistedStates.push({ status, output: output ?? null });
        },
        resetForRetry: async () => {},
      } as any,
      {
        executeAgency: async function* () {
          yield { type: 'text-delta', textDelta: 'Hello' } as any;
          return 'Hello World!';
        },
      } as any,
      { emit: () => {} } as any,
      { publish: () => {}, publishChunk: () => {} } as any,
    );

    await service.execute(task.id);

    expect(persistedStates).toContainEqual({ status: 'completed', output: 'Hello World!' });
  });

  it('routes streamed progress to the active parallel step context', async () => {
    const publishedChunks: any[] = [];
    const task = {
      id: 't-1',
      status: 'pending',
      output: null,
      agency: { id: 'a-1' },
    } as any;

    const service = new TaskExecutionService(
      {
        findById: async () => ({ ...task }),
        updateExecutionState: async (_id: string, status: string, output?: string | null) => {
          task.status = status as any;
          task.output = output ?? null;
        },
        resetForRetry: async () => {},
      } as any,
      {
        executeAgency: async function* () {
          yield { type: 'step-context', stepId: 'parallel-a' } as any;
          yield { type: 'text-delta', textDelta: 'A1' } as any;
          yield { type: 'tool-call', toolName: 'read_file', args: { path: 'a.txt' } } as any;
          yield { type: 'step-context', stepId: 'parallel-b' } as any;
          yield { type: 'reasoning-delta', textDelta: 'B thinking' } as any;
          yield { type: 'text-delta', textDelta: 'B1' } as any;
          return 'done';
        },
      } as any,
      { emit: () => {} } as any,
      {
        publish: () => {},
        publishChunk: (chunk: any) => publishedChunks.push(chunk),
      } as any,
    );

    await service.execute(task.id);

    expect(
      publishedChunks.filter((chunk) => chunk.type === 'text-delta' || chunk.type === 'tool-call' || chunk.type === 'reasoning'),
    ).toEqual([
      { taskId: 't-1', type: 'text-delta', text: 'A1', stepId: 'parallel-a' },
      { taskId: 't-1', type: 'tool-call', toolName: 'read_file', args: { path: 'a.txt' }, stepId: 'parallel-a' },
      { taskId: 't-1', type: 'reasoning', text: 'B thinking', stepId: 'parallel-b' },
      { taskId: 't-1', type: 'text-delta', text: 'B1', stepId: 'parallel-b' },
    ]);
  });
});
