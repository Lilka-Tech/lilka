import { describe, expect, it } from 'bun:test';
import { TaskRepositoryAdapter } from '@/server/lilka/tasks/outbound/adapters/task.repository.adapter';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('TaskRepositoryAdapter', () => {
  it('finds all tasks with agency relation', async () => {
    let capturedArgs: any;

    const repo = new TaskRepositoryAdapter(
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

    const repo = new TaskRepositoryAdapter(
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

  it('filters tasks by project boundary', async () => {
    let capturedWhere: any;
    const repo = new TaskRepositoryAdapter(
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

    await repo.findAll({ projectId: 'project-123' });
    expect(capturedWhere.where.projectId).toBe('project-123');
  });
});
