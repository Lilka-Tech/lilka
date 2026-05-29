import { describe, expect, it } from 'bun:test';
import { MemoryContextService } from '@/server/lilka/memories/domain/services/memory-context.service';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import { MemoryStrategyKind } from '@/server/shared/enums/memories/memory-strategy-kind.enum';

describe('MemoryContextService', () => {
  it('builds prompt context from active scoped memories', async () => {
    const service = new MemoryContextService({
      findScopeSetting: async () => ({ enabled: true, maxContextEntries: 12, memoryStrategy: null }),
      queryMemories: async ({ scopeType }: any) =>
        scopeType === MemoryScopeType.AGENT ? [{ title: 'Use focused tests', content: 'Prefer slice validation before global checks.' }] : [],
    } as any);

    const context = await service.build({ agentId: '00000000-0000-0000-0000-000000000001', query: 'tests' });

    expect(context).toContain('Memórias relevantes');
    expect(context).toContain('Use focused tests');
  });

  it('does not query entries for unconfigured external MCP strategy', async () => {
    let queried = false;
    const service = new MemoryContextService({
      findScopeSetting: async () => ({ enabled: true, maxContextEntries: 12, memoryStrategy: { kind: MemoryStrategyKind.EXTERNAL_MCP, config: null } }),
      queryMemories: async () => {
        queried = true;
        return [];
      },
    } as any);

    const context = await service.build({ agentId: '00000000-0000-0000-0000-000000000001', query: 'anything' });

    expect(context).toBe('');
    expect(queried).toBe(false);
  });

  it('filters entries linked to unconfigured external MCP strategy', async () => {
    const service = new MemoryContextService({
      findScopeSetting: async () => ({ enabled: true, maxContextEntries: 12, memoryStrategy: null }),
      queryMemories: async () => [
        {
          title: 'External result',
          content: 'Should be skipped.',
          memoryStrategy: { kind: MemoryStrategyKind.EXTERNAL_MCP, config: null },
        },
        {
          title: 'Local result',
          content: 'Should be included.',
          memoryStrategy: { kind: MemoryStrategyKind.PROJECT_KNOWLEDGE, config: {} },
        },
      ],
    } as any);

    const context = await service.build({ projectId: '00000000-0000-0000-0000-000000000001', query: 'anything' });

    expect(context).toContain('Local result');
    expect(context).not.toContain('External result');
  });
});
