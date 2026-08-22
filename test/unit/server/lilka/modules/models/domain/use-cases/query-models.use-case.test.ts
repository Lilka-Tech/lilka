import { describe, expect, it } from 'bun:test';
import { QueryModelsUseCase } from '@/server/lilka/models/domain/use-cases/query-models.use-case';

const loggerMock = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} };

describe('QueryModelsUseCase', () => {
  it('delegates to repository findAll', async () => {
    const useCase = new QueryModelsUseCase(
      loggerMock as any,
      { findAll: async () => [] } as any,
      { findAll: async () => [] } as any,
      { discoverModels: async () => [] } as any,
    );

    const result = await useCase.execute();
    expect(result).toEqual([]);
  });
});
