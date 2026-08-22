import { describe, expect, it } from 'bun:test';
import { QueryTasksUseCase } from '@/server/lilka/tasks/domain/use-cases/query-tasks.use-case';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';

describe('QueryTasksUseCase', () => {
  it('delegates to TaskRepository.findAll', async () => {
    let receivedFilter: any;
    const repositoryMock = {
      findAll: async (filter: any) => {
        receivedFilter = filter;
        return [];
      },
    };

    const loggerMock = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} };

    const useCase = new QueryTasksUseCase(repositoryMock as any, loggerMock as any);
    const result = await useCase.execute({ status: TaskStatus.PENDING });

    expect(result).toEqual([]);
    expect(receivedFilter).toEqual({ status: TaskStatus.PENDING });
  });
});
