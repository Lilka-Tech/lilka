import { describe, expect, it } from 'bun:test';
import { toTaskListResponse } from '@/server/lilka/tasks/inbound/mappers/task-response.mapper';
import { TaskRouter } from '@/server/lilka/tasks/inbound/routers/task.router';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('TaskRouter', () => {
  it('delegates queryTasks to QueryTasksUseCase', async () => {
    const tasks = [
      {
        id: '1',
        type: 'raw',
        status: 'pending' as any,
        input: 'test',
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ] as any[];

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
      {} as any,
    );

    const result = await router.queryTasks();
    expect(result).toEqual(toTaskListResponse(tasks));
  });
});
