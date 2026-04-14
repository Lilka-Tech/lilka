import { describe, expect, it } from 'bun:test';
import { QueryTasksUseCase } from '@/server/lilka/tasks/domain/use-cases/query-tasks.use-case';

describe('QueryTasksUseCase', () => {
  it('delegates to TaskRepository.findAll', async () => {
    let receivedFilter: any;
    const repositoryMock = {
      findAll: async (filter: any) => {
        receivedFilter = filter;
        return [];
      },
    };

    const loggerMock = { info: () => {}, warn: () => {}, error: () => {} };

    const useCase = new QueryTasksUseCase(repositoryMock as any, loggerMock as any);
    const result = await useCase.execute({ status: 'pending' });

    expect(result).toEqual([]);
    expect(receivedFilter).toEqual({ status: 'pending' });
  });
});
