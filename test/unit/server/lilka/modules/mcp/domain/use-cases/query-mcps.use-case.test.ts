import { describe, expect, it } from 'bun:test';
import { QueryMcpsUseCase } from '@/server/lilka/mcp/domain/use-cases/query-mcps.use-case';

describe('QueryMcpsUseCase', () => {
  it('queries all MCPs', async () => {
    const useCase = new QueryMcpsUseCase(
      {
        findAll: async () => [],
      } as any,
      { info: () => {} } as any,
    );

    const mcps = await useCase.execute();
    expect(mcps).toEqual([]);
  });
});
