import { describe, expect, it } from 'bun:test';
import { DeleteTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/delete-task.use-case';

describe('DeleteTaskUseCase', () => {
  it('deletes a task via the repository', async () => {
    const deleted = { id: 't-1' };
    let receivedId = '';
    const useCase = new DeleteTaskUseCase(
      {
        delete: async (id: string) => {
          receivedId = id;
          return deleted;
        },
      } as any,
      { info: () => {}, warn: () => {}, error: () => {} } as any,
    );

    const result = await useCase.execute('t-1');
    expect(result).toEqual(deleted as any);
    expect(receivedId).toBe('t-1');
  });
});
