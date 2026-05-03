import { describe, expect, it } from 'bun:test';
import { TaskFormatter } from '@/server/lilka/tasks/inbound/formatters/task.formatter';
import { TaskRouter } from '@/server/lilka/tasks/inbound/routers/task.router';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('TaskRouter', () => {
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
    const router = new TaskRouter(
      createPinoLoggerMock() as any,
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
      {} as any,
      {} as any,
      {} as any,
      formatter,
    );

    const result = await router.queryTasks();
    expect(result).toEqual(formatter.toTaskListResponse(tasks));
  });
});
