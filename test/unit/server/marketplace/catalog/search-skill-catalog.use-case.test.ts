import { describe, expect, it, mock } from 'bun:test';
import { SearchSkillCatalogUseCase } from '@/server/api/skill-catalog/domain/use-cases/search-skill-catalog.use-case';
import type { SkillCatalogEntryEntity } from '@/server/api/skill-catalog/domain/entities/skill-catalog-entry.entity';

function skill(overrides: Partial<SkillCatalogEntryEntity> = {}): SkillCatalogEntryEntity {
  return {
    id: 'skill-id',
    ref: 'skills-sh:owner/plan-skill',
    name: 'Plan Skill',
    description: 'Planning helper',
    source: 'skills-sh',
    files: null,
    scripts: null,
    artifactId: null,
    version: null,
    publisherId: 'skills-sh',
    price: 0,
    currency: 'USD',
    status: 'published',
    tags: [],
    downloadCount: 1,
    publishedAt: new Date(),
    lastIndexedAt: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as SkillCatalogEntryEntity;
}

describe('SearchSkillCatalogUseCase', () => {
  it('returns cached skills immediately for empty query without calling external sources', async () => {
    const search = mock(async () => [skill(), skill({ id: 'skill-2', ref: 'skills-sh:owner/code-skill', name: 'Code Skill' })]);
    const externalSearch = mock(async () => {
      throw new Error('should not query external sources when cache already has results');
    });

    const useCase = new SearchSkillCatalogUseCase(
      { info: () => {}, warn: () => {} } as any,
      { search, upsertByRef: mock(async () => skill()) } as any,
      [{ source: 'skills-sh', search: externalSearch }] as any,
    );

    const results = await useCase.execute('', 24);

    expect(results).toHaveLength(2);
    expect(search).toHaveBeenCalledTimes(1);
    expect(externalSearch).not.toHaveBeenCalled();
  });

  it('returns cached skills for user query without calling external sources', async () => {
    const search = mock(async () => [skill()]);
    const externalSearch = mock(async () => {
      throw new Error('should not query external sources when cache already has results');
    });

    const useCase = new SearchSkillCatalogUseCase(
      { info: () => {}, warn: () => {} } as any,
      { search, upsertByRef: mock(async () => skill()) } as any,
      [{ source: 'skills-sh', search: externalSearch }] as any,
    );

    const results = await useCase.execute('plan', 24);

    expect(results).toHaveLength(1);
    expect(search).toHaveBeenCalledTimes(1);
    expect(externalSearch).not.toHaveBeenCalled();
  });

  it('limits live fetch to two seed queries when cache is empty', async () => {
    let searchInvocation = 0;
    const search = mock(async () => {
      searchInvocation++;
      if (searchInvocation === 1) return [];
      return [skill({ ref: 'skills-sh:owner/live-skill', name: 'Live Skill' })];
    });
    const externalQueries: string[] = [];
    const externalSearch = mock(async (query: string) => {
      externalQueries.push(query);
      return [{ ref: 'skills-sh:owner/live-skill', name: 'Live Skill', description: 'Live helper' }];
    });

    const useCase = new SearchSkillCatalogUseCase(
      { info: () => {}, warn: () => {} } as any,
      {
        search,
        upsertByRef: mock(async (entry) => skill({ ref: entry.ref, name: entry.name, description: entry.description })),
      } as any,
      [{ source: 'skills-sh', search: externalSearch }] as any,
    );

    const results = await useCase.execute('', 24);

    expect(externalQueries).toEqual(['plan', 'code']);
    expect(results).toHaveLength(1);
    expect(results[0]?.name).toBe('Live Skill');
  });
});
