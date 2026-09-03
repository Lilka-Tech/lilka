import { describe, expect, it } from 'bun:test';
import { MemoryContextService } from '@/server/lilka/memories/domain/services/memory-context.service';
import { renderMemoryContextBundle } from '@/server/lilka/memories/domain/services/memory-context.types';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';

function createService(overrides: {
  findScopeSetting?: (scope: any) => Promise<any>;
  findProfile?: (scope: any) => Promise<any>;
  queryMemories?: (input: any) => Promise<any[]>;
}) {
  return new MemoryContextService({
    findScopeSetting: overrides.findScopeSetting ?? (async () => null),
    findProfile: overrides.findProfile ?? (async () => null),
    queryMemories: overrides.queryMemories ?? (async () => []),
  } as any);
}

describe('MemoryContextService', () => {
  it('builds prompt context from active profiles and granular memories by scope order', async () => {
    const scopes: any[] = [];
    const service = createService({
      findProfile: async (scope: any) => {
        scopes.push(scope);
        if (scope.scopeType === MemoryScopeType.USER) return { active: true, content: 'Prefere respostas diretas.' };
        if (scope.scopeType === MemoryScopeType.PROJECT) {
          return { id: 'profile-project', version: 3, active: true, content: 'Lilka usa NestJS e tRPC.' };
        }
        return null;
      },
      queryMemories: async (input: any) => {
        if (input.scopeType === MemoryScopeType.PROJECT) {
          return [{ title: 'Fix Bug', content: 'Fixed the auth bug.' }];
        }
        return [];
      },
    });

    const projectId = '00000000-0000-0000-0000-000000000001';
    const userProfileId = '00000000-0000-0000-0000-000000000002';
    const bundle = await service.build({ userProfileId, projectId, query: 'tests' });
    const context = renderMemoryContextBundle(bundle);

    expect(scopes).toEqual([
      { scopeType: MemoryScopeType.USER, scopeId: userProfileId },
      { scopeType: MemoryScopeType.PROJECT, scopeId: projectId },
    ]);
    expect(context).toContain('# MemPalace — contexto de memória desta execução');
    expect(context).toContain('query_memories');
    expect(context).toContain('### Privada · Usuário');
    expect(context).toContain('#### Memória principal');
    expect(context).toContain('[profile=profile-project; version=3]');
    expect(context).toContain('Prefere respostas diretas.');
    expect(context).toContain('### Compartilhada · Projeto');
    expect(context).toContain('#### Memórias granulares');
    expect(context).toContain('**Fix Bug**: Fixed the auth bug.');
    expect(bundle.userMemory?.profile?.content).toBe('Prefere respostas diretas.');
    expect(bundle.projectMemory?.profile?.content).toBe('Lilka usa NestJS e tRPC.');
    expect(bundle.projectMemory?.entries).toEqual([expect.objectContaining({ title: 'Fix Bug' })]);
  });

  it('prefers query-matched granular memories when a search term is provided', async () => {
    const queries: any[] = [];
    const service = createService({
      findProfile: async () => null,
      queryMemories: async (input: any) => {
        queries.push(input);
        if (input.query === 'auth') {
          return [{ title: 'Auth fix', content: 'Use JWT refresh tokens.' }];
        }
        return [{ title: 'Recent', content: 'Unrelated recent memory.' }];
      },
    });

    const bundle = await service.build({
      userProfileId: '00000000-0000-0000-0000-000000000002',
      projectId: '00000000-0000-0000-0000-000000000001',
      query: 'auth',
    });

    const context = renderMemoryContextBundle(bundle);
    expect(queries[0]).toMatchObject({ query: 'auth', scopeType: MemoryScopeType.USER });
    expect(context).toContain('Auth fix');
    expect(context).not.toContain('Unrelated recent memory.');
  });

  it('respects maxContextEntries from scope settings', async () => {
    const service = createService({
      findScopeSetting: async () => ({ enabled: true, maxContextEntries: 3 }),
      findProfile: async () => null,
      queryMemories: async (input: any) => {
        expect(input.take).toBe(3);
        return [];
      },
    });

    await service.build({ userProfileId: '00000000-0000-0000-0000-000000000002', query: 'bounded' });
  });

  it('skips disabled scope settings', async () => {
    const service = createService({
      findScopeSetting: async ({ scopeType }: any) => (scopeType === MemoryScopeType.PROJECT ? { enabled: false } : null),
      findProfile: async (scope: any) =>
        scope.scopeType === MemoryScopeType.PROJECT ? { active: true, content: 'Should not be injected.' } : { active: true, content: 'Global profile.' },
    });

    const bundle = await service.build({
      userProfileId: '00000000-0000-0000-0000-000000000002',
      projectId: '00000000-0000-0000-0000-000000000001',
    });

    const context = renderMemoryContextBundle(bundle);
    expect(context).toContain('Global profile.');
    expect(context).not.toContain('Should not be injected.');
  });

  it('returns an empty context when active profiles have no content', async () => {
    const service = createService({
      findProfile: async () => ({ active: true, content: '   ' }),
    });

    const context = await service.build({ query: 'anything' });

    expect(context).toEqual({});
  });
});
