import { describe, expect, it } from 'bun:test';
import { UpdateTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/update-task.use-case';

describe('UpdateTaskUseCase', () => {
  it('updates a task via the repository', async () => {
    const updated = { id: 't-1', input: 'new input' };
    const useCase = new UpdateTaskUseCase(
      { update: async () => updated } as any,
      { info: () => {}, warn: () => {}, error: () => {} } as any,
    );

    const result = await useCase.execute({ id: 't-1', input: 'new input' } as any);
    expect(result).toEqual(updated as any);
  });

  it('returns null when task is not found', async () => {
    const useCase = new UpdateTaskUseCase(
      { update: async () => null } as any,
      { info: () => {}, warn: () => {}, error: () => {} } as any,
    );

    const result = await useCase.execute({ id: 'missing' } as any);
    expect(result).toBeNull();
  });
});
