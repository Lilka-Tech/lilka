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
    const task = { id: 't-1', status: 'pending' } as any;
    let emittedEvent: any;

    const service = new TaskExecutionService(
      { findById: async () => null, save: async () => {} } as any,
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
});
