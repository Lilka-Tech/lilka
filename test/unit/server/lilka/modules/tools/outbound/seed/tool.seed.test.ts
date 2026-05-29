import { describe, expect, it } from 'bun:test';
import { ToolsSeed } from '@/server/lilka/tools/outbound/seed/tool.seed';

describe('ToolsSeed', () => {
  it('does not persist MCP runtime tools and removes stale rows for registered MCP tools', async () => {
    const created: string[] = [];
    const deleted: string[] = [];
    const updated: Array<{ id: string; data: unknown }> = [];
    const queryByName = new Map<string, Array<{ id: string; name: string; groupId?: string | null; description?: string; source?: string }>>([
      ['fetch_fetch', [{ id: 'stale-mcp-tool', name: 'fetch_fetch', groupId: null }]],
    ]);

    const seed = new ToolsSeed(
      {
        execute: async ({ name }: { name: string }) => queryByName.get(name) ?? [],
      } as any,
      {
        execute: async (data: { name: string }) => {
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
        ],
      } as any,
      { seedGroups: async () => {} } as any,
    );

    await seed.onApplicationBootstrap();

    expect(created).toContain('read_file');
    expect(created).toContain('progressive_tool_instructions');
    expect(created).toContain('progressive_skill_instructions');
    expect(deleted).toEqual(['stale-mcp-tool']);
  });
});
