import { describe, expect, it, mock } from 'bun:test';
import { SearchSkillCatalogUseCase } from '@/server/marketplace/skill-catalog/domain/use-cases/search-skill-catalog.use-case';

describe('SearchSkillCatalogUseCase', () => {
  it('searches only commercial listings persisted by the API', async () => {
    const search = mock(async () => [{ ref: 'paid:owner/package', source: 'paid' }]);
    const useCase = new SearchSkillCatalogUseCase({ info: () => {} } as never, { search } as never);
    const result = await useCase.execute('package', 24, 'paid');
    expect(search).toHaveBeenCalledWith('package', 24, 'paid');
    expect(result.map((entry) => entry.ref)).toEqual(['paid:owner/package']);
  });
});
