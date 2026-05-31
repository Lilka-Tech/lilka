import { describe, expect, it } from 'bun:test';
import { MemoryContextService } from '@/server/lilka/memories/domain/services/memory-context.service';
import { MemoryStrategyPolicyService } from '@/server/lilka/memory-strategies/domain/services/memory-strategy-policy.service';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import { MemoryStrategyKind } from '@/server/shared/enums/memories/memory-strategy-kind.enum';

const policy = new MemoryStrategyPolicyService({ findAll: async () => [] } as any);

function createService(overrides: {
  findScopeSetting?: (scope: any) => Promise<any>;
  queryMemories?: (input: any) => Promise<any[]>;
  strategies?: Array<{ kind: MemoryStrategyKind; enabled: boolean; config?: Record<string, unknown> | null; name?: string }>;
  executeMcpTool?: (name: string, args: Record<string, unknown>) => Promise<unknown>;
}) {
  const strategies = overrides.strategies ?? [
    { kind: MemoryStrategyKind.PROFILE_SUMMARY, enabled: true, config: {} },
    { kind: MemoryStrategyKind.PROJECT_KNOWLEDGE, enabled: true, config: {} },
    { kind: MemoryStrategyKind.AGENT_OPERATIONAL, enabled: true, config: {} },
    { kind: MemoryStrategyKind.SKILL_NOTES, enabled: true, config: {} },
    { kind: MemoryStrategyKind.EXTERNAL_MCP, enabled: false, config: { mcpId: null, searchToolName: null } },
  ];

  return new MemoryContextService(
    {
      findScopeSetting: overrides.findScopeSetting ?? (async () => null),
      queryMemories: overrides.queryMemories ?? (async () => []),
    } as any,
    { findAll: async () => strategies } as any,
    policy,
    { execute: overrides.executeMcpTool ?? (async () => null) } as any,
  );
}

describe('MemoryContextService', () => {
  it('uses default local strategy settings when a scope has no explicit setting', async () => {
    const queries: any[] = [];
    const service = createService({
      queryMemories: async (input: any) => {
        queries.push(input);
        return [{ title: 'Default project note', content: 'Use local memory by default.' }];
      },
    });

    const projectId = '00000000-0000-0000-0000-000000000001';
    const context = await service.build({ projectId, query: 'memory' });

    expect(queries[0]).toEqual({
      scopeType: MemoryScopeType.USER,
      scopeId: null,
      active: true,
      query: 'memory',
      take: 12,
    });
    expect(queries[1]).toEqual({
      scopeType: MemoryScopeType.PROJECT,
      scopeId: projectId,
      active: true,
      query: 'memory',
      take: 12,
    });
    expect(context).toContain('Default project note');
  });

  it('builds prompt context from active scoped memories', async () => {
    const service = createService({
      findScopeSetting: async () => ({ enabled: true, maxContextEntries: 12, memoryStrategy: null }),
      queryMemories: async ({ scopeType }: any) =>
        scopeType === MemoryScopeType.AGENT ? [{ title: 'Use focused tests', content: 'Prefer slice validation before global checks.' }] : [],
    });

    const context = await service.build({ agentId: '00000000-0000-0000-0000-000000000001', query: 'tests' });

    expect(context).toContain('Memórias relevantes');
    expect(context).toContain('Use focused tests');
  });

  it('does not query entries for unconfigured external MCP strategy', async () => {
    let queried = false;
    const service = createService({
      findScopeSetting: async () => ({ enabled: true, maxContextEntries: 12, memoryStrategy: { kind: MemoryStrategyKind.EXTERNAL_MCP, config: null } }),
      queryMemories: async () => {
        queried = true;
        return [];
      },
    });

    const context = await service.build({ agentId: '00000000-0000-0000-0000-000000000001', query: 'anything' });

    expect(context).toBe('');
    expect(queried).toBe(false);
  });

  it('uses configured custom strategy limits when the strategy is locally backed', async () => {
    const queries: any[] = [];
    const service = createService({
      findScopeSetting: async ({ scopeType }: any) =>
        scopeType === MemoryScopeType.AGENT
          ? { enabled: true, maxContextEntries: 3, memoryStrategy: { kind: MemoryStrategyKind.AGENT_OPERATIONAL, config: { channel: 'agent' } } }
          : { enabled: false, maxContextEntries: 12, memoryStrategy: null },
      queryMemories: async (input: any) => {
        queries.push(input);
        return [{ title: 'Agent runbook', content: 'Prefer focused checks.' }];
      },
    });

    const agentId = '00000000-0000-0000-0000-000000000001';
    const context = await service.build({ agentId, query: 'checks' });

    expect(queries).toHaveLength(1);
    expect(queries[0]).toMatchObject({
      scopeType: MemoryScopeType.AGENT,
      scopeId: agentId,
      active: true,
      query: 'checks',
      take: 3,
    });
    expect(context).toContain('Agent runbook');
  });

  it('filters entries linked to unconfigured external MCP strategy', async () => {
    const service = createService({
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
    });

    const context = await service.build({ projectId: '00000000-0000-0000-0000-000000000001', query: 'anything' });

    expect(context).toContain('Local result');
    expect(context).not.toContain('External result');
  });

  it('skips memories tied to globally disabled strategies', async () => {
    const service = createService({
      strategies: [
        { kind: MemoryStrategyKind.PROFILE_SUMMARY, enabled: true, config: {} },
        { kind: MemoryStrategyKind.PROJECT_KNOWLEDGE, enabled: false, config: {} },
      ],
      findScopeSetting: async () => ({ enabled: true, maxContextEntries: 12, memoryStrategy: null }),
      queryMemories: async () => [
        {
          title: 'Disabled strategy memory',
          content: 'Should be skipped.',
          memoryStrategy: { kind: MemoryStrategyKind.PROJECT_KNOWLEDGE, config: {} },
        },
        {
          title: 'Enabled strategy memory',
          content: 'Should be included.',
          memoryStrategy: { kind: MemoryStrategyKind.PROFILE_SUMMARY, config: {} },
        },
      ],
    });

    const context = await service.build({ query: 'prefs' });

    expect(context).toContain('Enabled strategy memory');
    expect(context).not.toContain('Disabled strategy memory');
  });

  it('queries MemPalace when external MCP strategy is enabled and configured', async () => {
    const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
    const service = createService({
      strategies: [
        {
          kind: MemoryStrategyKind.EXTERNAL_MCP,
          enabled: true,
          name: 'MemPalace',
          config: {
            mcpId: '00000000-0000-0000-0000-000000000099',
            searchToolName: 'mempalace_mempalace_search',
            mcpName: 'MemPalace',
            searchLimit: 3,
          },
        },
      ],
      executeMcpTool: async (name, args) => {
        calls.push({ name, args });
        return {
          results: [{ text: 'Prefere TypeScript strict.', wing: 'workspace', similarity: 0.91 }],
        };
      },
    });

    const context = await service.build({ query: 'typescript preferences' });

    expect(calls).toEqual([
      {
        name: 'mempalace_mempalace_search',
        args: { query: 'typescript preferences', limit: 3 },
      },
    ]);
    expect(context).toContain('Memórias externas (MemPalace)');
    expect(context).toContain('Prefere TypeScript strict');
  });
});
