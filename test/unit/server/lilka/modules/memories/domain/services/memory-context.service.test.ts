import { describe, expect, it } from 'bun:test';
import { MemoryContextService } from '@/server/lilka/memories/domain/services/memory-context.service';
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
        if (scope.scopeType === MemoryScopeType.PROJECT) return { active: true, content: 'Lilka usa NestJS e tRPC.' };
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
    const context = await service.build({ projectId, query: 'tests' });

    expect(scopes).toEqual([
      { scopeType: MemoryScopeType.USER, scopeId: null },
      { scopeType: MemoryScopeType.PROJECT, scopeId: projectId },
    ]);
    expect(context).toContain('# Arquivo de memória principal');
    expect(context).toContain('### Escopo: user');
    expect(context).toContain('#### Memória Consolidada');
    expect(context).toContain('Prefere respostas diretas.');
    expect(context).toContain('### Escopo: project/00000000-0000-0000-0000-000000000001');
    expect(context).toContain('#### Memórias Granulares Recentes');
    expect(context).toContain('**Fix Bug**: Fixed the auth bug.');
  });

  it('skips disabled scope settings', async () => {
    const service = createService({
      findScopeSetting: async ({ scopeType }: any) => (scopeType === MemoryScopeType.AGENT ? { enabled: false } : null),
      findProfile: async (scope: any) =>
        scope.scopeType === MemoryScopeType.AGENT ? { active: true, content: 'Should not be injected.' } : { active: true, content: 'Global profile.' },
    });

    const context = await service.build({ agentId: '00000000-0000-0000-0000-000000000001' });

    expect(context).toContain('Global profile.');
    expect(context).not.toContain('Should not be injected.');
  });

  it('returns an empty context when active profiles have no content', async () => {
    const service = createService({
      findProfile: async () => ({ active: true, content: '   ' }),
    });

    const context = await service.build({ query: 'anything' });

    expect(context).toBe('');
  });
});
