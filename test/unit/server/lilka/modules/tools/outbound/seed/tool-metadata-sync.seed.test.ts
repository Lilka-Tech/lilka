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

  it('removes stale embedded browser tools during metadata sync', async () => {
    const deleted: string[] = [];
    const queryByName = new Map<string, Array<{ id: string; name: string; groupId?: string | null }>>([
      ['browser_navigate', [{ id: 'legacy-browser-navigate', name: 'browser_navigate', groupId: 'system-browser' }]],
      ['browser_screenshot', [{ id: 'legacy-browser-screenshot', name: 'browser_screenshot', groupId: 'system-browser' }]],
    ]);

    const seed = new ToolMetadataSyncSeed(
      {
        execute: async ({ name }: { name: string }) => queryByName.get(name) ?? [],
      } as any,
      { execute: async () => {} } as any,
      { execute: async () => {} } as any,
      {
        execute: async (id: string) => {
          deleted.push(id);
        },
      } as any,
      { execute: async () => ({ id: 'browser-cli-group', slug: 'browser_cli' }) } as any,
      {
        values: () => [
          {
            name: 'browse_open',
            description: 'Open a URL with the browse CLI.',
            group: 'browser_cli',
            parametersSchema: {},
          },
        ],
      } as any,
      { warn: () => {} } as any,
    );

    await seed.sync();

    expect(deleted).toEqual(['legacy-browser-navigate', 'legacy-browser-screenshot']);
  });

  it('updates existing persisted tool metadata when registry definitions change', async () => {
    const updated: Array<{ id: string; data: any }> = [];

    const seed = new ToolMetadataSyncSeed(
      {
        execute: async () => [
          {
            id: 'tool-1',
            name: 'file_read',
            description: 'Old description',
            parametersSchema: { type: 'object', properties: {} },
            source: 'internal',
            groupId: null,
          },
        ],
      } as any,
      { execute: async () => {} } as any,
      {
        execute: async (id: string, data: any) => {
          updated.push({ id, data });
        },
      } as any,
      { execute: async () => {} } as any,
      { execute: async () => ({ id: 'filesystem-group', slug: 'filesystem' }) } as any,
      {
        values: () => [
          {
            name: 'file_read',
            description: 'Read file content with clear semantics',
            group: 'filesystem',
            parametersSchema: {
              type: 'object',
              properties: { path: { type: 'string', description: 'File path.' } },
              required: ['path'],
            },
          },
        ],
      } as any,
      { warn: () => {} } as any,
    );

    await seed.sync();

    expect(updated).toEqual([
      {
        id: 'tool-1',
        data: {
          description: 'Read file content with clear semantics',
          parametersSchema: {
            type: 'object',
            properties: { path: { type: 'string', description: 'File path.' } },
            required: ['path'],
          },
          groupId: 'filesystem-group',
        },
      },
    ]);
  });
});
