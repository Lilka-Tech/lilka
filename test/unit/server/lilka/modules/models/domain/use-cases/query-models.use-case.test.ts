import { describe, expect, it } from 'bun:test';
import { QueryModelsUseCase } from '@/server/lilka/models/domain/use-cases/query-models.use-case';

const loggerMock = { info: () => {}, warn: () => {}, error: () => {} };

describe('QueryModelsUseCase', () => {
  it('delegates to repository findAll', async () => {
    const useCase = new QueryModelsUseCase({ findAll: async () => [] } as any, loggerMock as any);

    const result = await useCase.execute();
    expect(result).toEqual([]);
  });
});
