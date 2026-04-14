import { describe, expect, it } from 'bun:test';
import { CreateTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/create-task.use-case';

describe('CreateTaskUseCase', () => {
  it('creates a task via the repository', async () => {
    const created = { id: 't-1', type: 'raw' };
    const useCase = new CreateTaskUseCase(
      { create: async () => created } as any,
      { info: () => {}, warn: () => {}, error: () => {} } as any,
    );

    const result = await useCase.execute({ type: 'raw', input: 'hello' } as any);
    expect(result).toEqual(created as any);
  });

  it('returns null when creation fails', async () => {
    const useCase = new CreateTaskUseCase(
      { create: async () => null } as any,
      { info: () => {}, warn: () => {}, error: () => {} } as any,
    );

    const result = await useCase.execute({ type: 'raw' } as any);
    expect(result).toBeNull();
  });
});
