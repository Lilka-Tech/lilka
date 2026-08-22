import { describe, expect, it } from 'bun:test';
import { QueryMcpsUseCase } from '@/server/lilka/mcps/domain/use-cases/query-mcps.use-case';

describe('QueryMcpsUseCase', () => {
  it('queries all MCPs', async () => {
    const useCase = new QueryMcpsUseCase(
      { info: () => {}, debug: () => {} } as any,
      {
        findAll: async () => [],
      } as any,
    );

    const mcps = await useCase.execute();
    expect(mcps).toEqual([]);
  });
});
