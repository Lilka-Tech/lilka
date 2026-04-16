import { describe, expect, it } from 'bun:test';
import { TaskFormatter } from '@/server/lilka/tasks/inbound/formatters/task.formatter';
import { TasksRouter } from '@/server/lilka/tasks/inbound/routers/tasks.router';

describe('TasksRouter', () => {
  it('delegates queryTasks to QueryTasksUseCase', async () => {
    const tasks = [
      {
        id: '1',
        type: 'raw',
        status: 'pending',
        input: 'test',
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ] as any[];

    const formatter = new TaskFormatter();
    const router = new TasksRouter(
      { execute: async () => tasks } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      formatter,
    );

    const result = await router.queryTasks();
    expect(result).toEqual(formatter.toTaskListResponse(tasks));
  });
});
