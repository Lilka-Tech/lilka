import { describe, expect, it, mock } from 'bun:test';
import type { SkillCatalogEntryEntity } from '@/server/api/skill-catalog/domain/entities/skill-catalog-entry.entity';
import { SearchSkillCatalogUseCase } from '@/server/api/skill-catalog/domain/use-cases/search-skill-catalog.use-case';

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
  it('queries live sources even when the local result set satisfies the limit', async () => {
    const search = mock(async () => [skill(), skill({ id: 'skill-2', ref: 'skills-sh:owner/code-skill', name: 'Code Skill' })]);
    const externalSearch = mock(async () => [{ ref: 'skills-sh:owner/live-skill', name: 'Live Skill', description: 'Live helper' }]);

    const useCase = new SearchSkillCatalogUseCase(
      { info: () => {}, warn: () => {} } as any,
      { search, upsertByRef: mock(async (entry) => skill({ ref: entry.ref, name: entry.name, description: entry.description })) } as any,
      [{ source: 'skills-sh', search: externalSearch }] as any,
    );

    const results = await useCase.execute('plan', 2);

    expect(results).toHaveLength(2);
    expect(externalSearch).toHaveBeenCalledWith('plan', 2);
  });

  it('combines cached skills with live source results for a user query', async () => {
    const search = mock(async () => [skill()]);
    const externalSearch = mock(async () => [
      { ref: 'skills-sh:owner/live-skill', name: 'Live Skill', description: 'Live helper' },
      { ref: 'skills-sh:owner/plan-skill', name: 'Plan Skill', description: 'Planning helper' },
    ]);
    const upsertByRef = mock(async (entry) => skill({ ref: entry.ref, name: entry.name, description: entry.description }));

    const useCase = new SearchSkillCatalogUseCase(
      { info: () => {}, warn: () => {} } as any,
      { search, upsertByRef } as any,
      [{ source: 'skills-sh', search: externalSearch }] as any,
    );

    const results = await useCase.execute('plan', 24);

    expect(results.map((entry) => entry.ref)).toEqual(['skills-sh:owner/plan-skill', 'skills-sh:owner/live-skill']);
    expect(search).toHaveBeenCalledWith('plan', 24, undefined);
    expect(externalSearch).toHaveBeenCalledWith('plan', 24);
    expect(upsertByRef).toHaveBeenCalledTimes(2);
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

  it('preserves source filtering across cached and live results', async () => {
    const search = mock(async (_query: string, _limit: number, source?: string) => [
      skill({ ref: `${source}:owner/cached-skill`, name: 'Cached Skill', source }),
    ]);
    const skillsShSearch = mock(async () => {
      throw new Error('should not query an unselected source');
    });
    const registrySearch = mock(async () => [{ ref: 'skillregistry:owner/live-skill', name: 'Live Skill', description: 'Live helper' }]);

    const useCase = new SearchSkillCatalogUseCase(
      { info: () => {}, warn: () => {} } as any,
      {
        search,
        upsertByRef: mock(async (entry) => skill({ ref: entry.ref, name: entry.name, description: entry.description, source: 'skillregistry' })),
      } as any,
      [
        { source: 'skills-sh', search: skillsShSearch },
        { source: 'skillregistry', search: registrySearch },
      ] as any,
    );

    const results = await useCase.execute('live', 24, 'skillregistry');

    expect(search).toHaveBeenCalledWith('live', 24, 'skillregistry');
    expect(registrySearch).toHaveBeenCalledWith('live', 24);
    expect(skillsShSearch).not.toHaveBeenCalled();
    expect(results.every((entry) => entry.source === 'skillregistry')).toBe(true);
  });
});
