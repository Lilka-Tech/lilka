import { describe, expect, it } from 'bun:test';
import { QueryTaskByIdUseCase } from '@/server/lilka/tasks/domain/use-cases/query-task-by-id.use-case';

describe('QueryTaskByIdUseCase', () => {
  it('returns the task from repository', async () => {
    const task = { id: 't-1' };
    const useCase = new QueryTaskByIdUseCase(
      { findById: async () => task } as any,
      { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as any,
    );

    const result = await useCase.execute('t-1');
    expect(result).toEqual(task as any);
  });

  it('returns null when task is not found', async () => {
    const useCase = new QueryTaskByIdUseCase(
      { findById: async () => null } as any,
      { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as any,
    );

    const result = await useCase.execute('missing');
    expect(result).toBeNull();
  });
});
