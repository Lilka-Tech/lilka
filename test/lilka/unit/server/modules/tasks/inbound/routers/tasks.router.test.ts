import { describe, expect, it } from 'bun:test';
import { TasksRouter } from '@/server/modules/lilka/tasks/inbound/routers/tasks.router';

describe('TasksRouter', () => {
  it('delegates queryTasks to repository', async () => {
    const tasks = [{ id: '1', input: 'test' }] as any[];

    const router = new TasksRouter({ findAll: async () => tasks } as any, {} as any, {} as any);

    const result = await router.queryTasks();
    expect(result).toEqual(tasks);
  });
});
