import { describe, expect, it } from 'bun:test';
import { ToolMetadataSyncSeed } from '@/server/lilka/tools/outbound/bootstrap/tool-metadata-sync.seed';

describe('ToolMetadataSyncSeed', () => {
  it('does not persist MCP runtime tools and removes stale rows for registered MCP tools', async () => {
    const created: string[] = [];
    const deleted: string[] = [];
    const updated: Array<{ id: string; data: unknown }> = [];
    const queryByName = new Map<string, Array<{ id: string; name: string; groupId?: string | null; description?: string; source?: string }>>([
      ['fetch_fetch', [{ id: 'stale-mcp-tool', name: 'fetch_fetch', groupId: null }]],
    ]);

    const seed = new ToolMetadataSyncSeed(
      {
        execute: async ({ name }: { name: string }) => queryByName.get(name) ?? [],
      } as any,
      {
        execute: async (data: { name: string; source?: string }) => {
          created.push(data.name);
        },
      } as any,
      {
        execute: async (id: string, data: unknown) => {
          updated.push({ id, data });
        },
      } as any,
      {
        execute: async (id: string) => {
          deleted.push(id);
        },
      } as any,
      {
        execute: async (slug: string) => ({ id: `${slug}-group`, slug }),
      } as any,
      {
        values: () => [
          {
            name: 'read_file',
            description: 'Read a file',
            group: 'filesystem',
            parametersSchema: {},
          },
          {
            name: 'fetch_fetch',
            description: 'Fetch through an MCP server',
            group: 'mcp',
            parametersSchema: {},
          },
          {
            name: 'progressive_tool_instructions',
            description: 'Progressive tool help',
            group: 'ai',
            parametersSchema: { type: 'object', properties: {} },
            dbSource: 'instruction',
          },
          {
            name: 'progressive_skill_instructions',
            description: 'Progressive skill help',
            group: 'ai',
            parametersSchema: { type: 'object', properties: {} },
            dbSource: 'instruction',
          },
        ],
      } as any,
      { warn: () => {} } as any,
    );

    await seed.sync();

    expect(created).toContain('read_file');
    expect(created).toContain('progressive_tool_instructions');
    expect(created).toContain('progressive_skill_instructions');
    expect(deleted).toEqual(['stale-mcp-tool']);
  });

  it('skips tools with persist false', async () => {
    const created: string[] = [];

    const seed = new ToolMetadataSyncSeed(
      { execute: async () => [] } as any,
      {
        execute: async (data: { name: string }) => {
          created.push(data.name);
        },
      } as any,
      { execute: async () => {} } as any,
      { execute: async () => {} } as any,
      { execute: async () => ({ id: 'discovery-group', slug: 'discovery' }) } as any,
      {
        values: () => [
          {
            name: 'search_tools',
            description: 'Search',
            group: 'discovery',
            parametersSchema: {},
            persist: false,
            executeIn: 'discovery',
          },
        ],
      } as any,
      { warn: () => {} } as any,
    );

    await seed.sync();

    expect(created).toEqual([]);
  });
});
