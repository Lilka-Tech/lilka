import { describe, expect, it } from 'bun:test';
import { QueryTasksByStatusUseCase } from '@/server/lilka/tasks/domain/use-cases/query-tasks-by-status.use-case';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';

describe('QueryTasksByStatusUseCase', () => {
  it('delegates to TaskRepository.findByStatus', async () => {
    let receivedStatus = '';
    const useCase = new QueryTasksByStatusUseCase(
      {
        findByStatus: async (status: string) => {
          receivedStatus = status;
          return [];
        },
      } as any,
      { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as any,
    );

    const result = await useCase.execute(TaskStatus.PENDING);
    expect(result).toEqual([]);
    expect(receivedStatus).toBe(TaskStatus.PENDING);
  });
});
