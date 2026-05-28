import { describe, expect, it } from 'bun:test';
import { TaskRepository } from '@/server/lilka/tasks/domain/repositories/task.repository';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('TaskRepository', () => {
  it('finds all tasks with agency relation', async () => {
    let capturedArgs: any;

    const repo = new TaskRepository(
      createPinoLoggerMock() as any,
      {
        find: async (args: any) => {
          capturedArgs = args;
          return [];
        },
        findOne: async () => null,
        create: (data: any) => data,
        save: async (data: any) => data,
        update: async () => {},
        delete: async () => ({ affected: 0 }),
      } as any,
    );

    await repo.findAll();
    expect(capturedArgs.relations).toContain('agency');
  });

  it('finds tasks by status', async () => {
    let capturedWhere: any;

    const repo = new TaskRepository(
      createPinoLoggerMock() as any,
      {
        find: async (args: any) => {
          capturedWhere = args;
          return [];
        },
        findOne: async () => null,
        create: (data: any) => data,
        save: async (data: any) => data,
        update: async () => {},
        delete: async () => ({ affected: 0 }),
      } as any,
    );

    await repo.findByStatus(TaskStatus.PENDING);
    expect(capturedWhere.where.status).toBe(TaskStatus.PENDING);
  });
});
