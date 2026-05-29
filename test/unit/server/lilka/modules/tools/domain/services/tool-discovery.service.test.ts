import { describe, expect, it } from 'bun:test';
import { ToolDiscoveryService } from '@/server/lilka/tools/domain/services/tool-discovery.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('ToolDiscoveryService', () => {
  const registryTools = {
    file_read: {
      name: 'file_read',
      description: 'Read a file from the filesystem',
      group: 'system',
      parametersSchema: {
        type: 'object',
        properties: { path: { type: 'string' } },
        required: ['path'],
      },
      execute: async ({ path }: { path: string }) => `content of ${path}`,
    },
    file_write: {
      name: 'file_write',
      description: 'Write content to a file',
      group: 'system',
      parametersSchema: {
        type: 'object',
        properties: {
          path: { type: 'string' },
          content: { type: 'string' },
        },
        required: ['path', 'content'],
      },
      execute: async () => ({ success: true }),
    },
    git_status: {
      name: 'git_status',
      description: 'Show git status of the repository',
      group: 'system',
      parametersSchema: { type: 'object', properties: {} },
      execute: async () => 'clean',
    },
    list_agencies: {
      name: 'list_agencies',
      description: 'Listar todas as agências do workspace',
      group: 'workspace',
      parametersSchema: { type: 'object', properties: {} },
      execute: async () => [],
    },
    fetch_fetch: {
      name: 'fetch_fetch',
      description: 'Fetch a URL through the fetch MCP server',
      group: 'mcp',
      parametersSchema: {
        type: 'object',
        properties: { url: { type: 'string', format: 'uri' } },
        required: ['url'],
      },
      execute: async ({ url }: { url: string }) => [{ type: 'text', text: `fetched ${url}` }],
    },
    free_web_search_search: {
      name: 'free_web_search_search',
      description: 'Search the web using DuckDuckGo HTML results',
      group: 'mcp',
      parametersSchema: {
        type: 'object',
        properties: { query: { type: 'string' } },
        required: ['query'],
      },
      execute: async ({ query }: { query: string }) => [{ type: 'text', text: `searched ${query}` }],
    },
  };

  const mockRegistry = {
    get: (name: string) => registryTools[name as keyof typeof registryTools] ?? undefined,
    getAll: () => ({ ...registryTools }),
    values: () => Object.values(registryTools),
  } as any;

  const mockDispatcher = {
    has: (name: string) => name === 'list_agencies',
    getSchema: (name: string) => (name === 'list_agencies' ? registryTools.list_agencies : null),
    execute: async (name: string, _args: any) => {
      if (name === 'list_agencies') return [];
      throw new Error(`Workspace tool "${name}" not found`);
    },
    listAll: () => [registryTools.list_agencies],
  } as any;

  const mockMcpToolClient = {
    listTools: async (mcpNames: string[]) => {
      const normalizedNames = mcpNames.map((name) => name.toLowerCase().replace(/[^a-z0-9]/g, '_'));
      return [registryTools.fetch_fetch, registryTools.free_web_search_search].filter((tool) =>
        normalizedNames.some((name) => tool.name.startsWith(`${name}_`)),
      );
    },
    executeTool: async (name: string, args: Record<string, unknown>, abortSignal?: AbortSignal) => {
      const tool = registryTools[name as keyof typeof registryTools];
      if (!tool?.execute) throw new Error(`MCP tool "${name}" not found`);
      return tool.execute(args as never, abortSignal);
    },
  } as any;

  const createService = () => new ToolDiscoveryService(createPinoLoggerMock() as any, mockRegistry, mockDispatcher, mockMcpToolClient);
  const allPermissions = ['file_read', 'file_write', 'git_status', 'list_agencies'];

  describe('search', () => {
    it('finds tools by name keyword', () => {
      const service = createService();
      const results = service.search('file', false, allPermissions);
      expect(results).toHaveLength(2);
      expect(results.map((r: any) => r.name)).toContain('file_read');
      expect(results.map((r: any) => r.name)).toContain('file_write');
    });

    it('finds tools by description keyword', () => {
      const service = createService();
      const results = service.search('repository', false, allPermissions);
      expect(results).toHaveLength(1);
      expect(results[0].name).toBe('git_status');
    });

    it('returns name + description without schema by default', () => {
      const service = createService();
      const results = service.search('file_read', false, allPermissions);
      expect(results[0]).toHaveProperty('name');
      expect(results[0]).toHaveProperty('description');
      expect(results[0]).not.toHaveProperty('parameters');
    });

    it('returns schema when include_schema is true', () => {
      const service = createService();
      const results = service.search('file_read', true, allPermissions);
      expect(results[0]).toHaveProperty('parameters');
      expect(results[0].parameters).toHaveProperty('properties');
    });

    it('filters by agent permissions', () => {
      const service = createService();
      const results = service.search('file', false, ['file_read']);
      expect(results).toHaveLength(1);
      expect(results[0].name).toBe('file_read');
    });

    it('returns empty array when no match', () => {
      const service = createService();
      const results = service.search('nonexistent_xyz', false, allPermissions);
      expect(results).toHaveLength(0);
    });

    it('is case-insensitive', () => {
      const service = createService();
      const results = service.search('FILE', false, allPermissions);
      expect(results).toHaveLength(2);
    });

    it('matches multiple query terms (AND logic, ranked by relevance)', () => {
      const service = createService();
      const results = service.search('file read', false, allPermissions);
      // AND logic: all terms must match — only file_read matches both "file" and "read"
      expect(results).toHaveLength(1);
      expect(results[0].name).toBe('file_read');
    });

    it('includes workspace tools in results', () => {
      const service = createService();
      const results = service.search('agencies', false, allPermissions);
      expect(results).toHaveLength(1);
      expect(results[0].name).toBe('list_agencies');
    });

    it('discovers skill catalog tools through progressive discovery', () => {
      const skillTool = {
        name: 'search_skills',
        description: 'Search installed and remote skills by keyword',
        group: 'skills',
        parametersSchema: {
          type: 'object',
          properties: { query: { type: 'string' } },
        },
        execute: async () => [],
      };
      const service = new ToolDiscoveryService(
        createPinoLoggerMock() as any,
        {
          ...mockRegistry,
          get: (name: string) => (name === 'search_skills' ? skillTool : mockRegistry.get(name)),
          getAll: () => ({ ...registryTools, search_skills: skillTool }),
          values: () => [...Object.values(registryTools), skillTool],
        } as any,
        mockDispatcher,
        mockMcpToolClient,
      );

      const results = service.search('skill', true, [...allPermissions, 'search_skills']);

      expect(results.map((result) => result.name)).toContain('search_skills');
      expect(results.find((result) => result.name === 'search_skills')?.parameters).toHaveProperty('properties');
    });

    it('does not expose MCP tools through general search', () => {
      const service = createService();
      const results = service.search('fetch', false, ['fetch_fetch']);

      expect(results).toHaveLength(0);
    });

    it('returns all permitted tools when query is empty', () => {
      const service = createService();
      const results = service.search('', false, allPermissions);
      expect(results).toHaveLength(4);
      const names = results.map((r: any) => r.name);
      expect(names).toContain('file_read');
      expect(names).toContain('file_write');
      expect(names).toContain('git_status');
      expect(names).toContain('list_agencies');
    });

    it('returns all permitted tools when query is whitespace-only', () => {
      const service = createService();
      const results = service.search('   ', false, allPermissions);
      expect(results).toHaveLength(4);
      const names = results.map((r: any) => r.name);
      expect(names).toContain('file_read');
      expect(names).toContain('file_write');
      expect(names).toContain('git_status');
      expect(names).toContain('list_agencies');
    });

    it('returns empty array when empty query but no permissions', () => {
      const service = createService();
      const results = service.search('', false, []);
      expect(results).toHaveLength(0);
    });
  });

  describe('execute', () => {
    it('executes a registry tool', async () => {
      const service = createService();
      const result = await service.execute('file_read', { path: '/test.txt' }, allPermissions);
      expect(result).toBe('content of /test.txt');
    });

    it('executes a workspace tool via dispatcher', async () => {
      const service = createService();
      const result = await service.execute('list_agencies', {}, allPermissions);
      expect(result).toEqual([]);
    });

    it('executes skill catalog tools by name through execute_tool permissions', async () => {
      const skillTool = {
        name: 'read_skill',
        description: 'Read a file from a skill',
        group: 'skills',
        parametersSchema: {
          type: 'object',
          properties: { ref: { type: 'string' } },
          required: ['ref'],
        },
        execute: async ({ ref }: { ref: string }) => ({ name: 'Browser', path: 'SKILL.md', content: ref, scripts: [] }),
      };
      const service = new ToolDiscoveryService(
        createPinoLoggerMock() as any,
        {
          ...mockRegistry,
          get: (name: string) => (name === 'read_skill' ? skillTool : mockRegistry.get(name)),
          getAll: () => ({ ...registryTools, read_skill: skillTool }),
          values: () => [...Object.values(registryTools), skillTool],
        } as any,
        mockDispatcher,
        mockMcpToolClient,
      );

      const result = await service.execute('read_skill', { ref: 'installed:skill-1' }, [...allPermissions, 'read_skill'], undefined, ['installed:skill-1']);

      expect(result).toEqual({ name: 'Browser', path: 'SKILL.md', content: 'installed:skill-1', scripts: [] });
    });

    it('returns error for unknown tool', async () => {
      const service = createService();
      const result = (await service.execute('nonexistent', {}, allPermissions)) as { error: string };
      expect(result).toHaveProperty('error');
      expect(result.error).toContain('not found');
    });

    it('returns error for tool without permission', async () => {
      const service = createService();
      const result = (await service.execute('file_read', { path: '/test.txt' }, ['git_status'])) as { error: string };
      expect(result).toHaveProperty('error');
      expect(result.error).toContain('Permission denied');
    });

    it('returns validation error for invalid args', async () => {
      const service = createService();
      const result = (await service.execute('file_read', {}, allPermissions)) as { error: string };
      expect(result).toHaveProperty('error');
      expect(result.error).toContain('Validation error');
    });

    it('returns validation error for wrong arg type', async () => {
      const service = createService();
      const result = (await service.execute('file_write', { path: 123, content: 'hello' }, allPermissions)) as { error: string };
      expect(result).toHaveProperty('error');
      expect(result.error).toContain('Validation error');
    });

    it('does not execute MCP tools through general execution', async () => {
      const service = createService();
      const result = (await service.execute('fetch_fetch', { url: 'https://example.com' }, ['fetch_fetch'])) as { error: string };

      expect(result.error).toContain('execute_mcp');
    });

    it('returns execution error when tool throws', async () => {
      const failRegistry = {
        ...mockRegistry,
        get: (name: string) => {
          if (name === 'fail_tool') {
            return {
              name: 'fail_tool',
              description: 'A tool that fails',
              group: 'system',
              parametersSchema: { type: 'object', properties: {} },
              execute: async () => {
                throw new Error('boom');
              },
            };
          }
          return mockRegistry.get(name);
        },
        getAll: () => ({
          ...registryTools,
          fail_tool: {
            name: 'fail_tool',
            description: 'A tool that fails',
            group: 'system',
            parametersSchema: { type: 'object', properties: {} },
            execute: async () => {
              throw new Error('boom');
            },
          },
        }),
        values: () => [
          ...Object.values(registryTools),
          {
            name: 'fail_tool',
            description: 'A tool that fails',
            group: 'system',
            parametersSchema: { type: 'object', properties: {} },
            execute: async () => {
              throw new Error('boom');
            },
          },
        ],
      } as any;
      const service = new ToolDiscoveryService(createPinoLoggerMock() as any, failRegistry, mockDispatcher, mockMcpToolClient);
      const result = (await service.execute('fail_tool', {}, [...allPermissions, 'fail_tool'])) as { error: string };
      expect(result).toHaveProperty('error');
      expect(result.error).toContain('Execution error');
    });
  });

  describe('findMcp', () => {
    it('finds MCP tools for attached MCP servers', async () => {
      const service = createService();
      const results = await service.findMcp('fetch', false, ['fetch']);

      expect(results).toHaveLength(1);
      expect(results[0].name).toBe('fetch_fetch');
    });

    it('ignores URL noise when finding MCP tools', async () => {
      const service = createService();
      const results = await service.findMcp('fetch https://example.com', false, ['fetch']);

      expect(results).toHaveLength(1);
      expect(results[0].name).toBe('fetch_fetch');
    });

    it('returns schemas for MCP tools when requested', async () => {
      const service = createService();
      const results = await service.findMcp('fetch', true, ['fetch']);

      expect(results[0].parameters).toHaveProperty('properties');
    });

    it('matches hyphenated MCP server names against normalized tool prefixes', async () => {
      const service = createService();
      const results = await service.findMcp('free-web-search', true, ['free-web-search']);

      expect(results).toHaveLength(1);
      expect(results[0].name).toBe('free_web_search_search');
    });

    it('does not expose MCP tools from unattached servers', async () => {
      const service = createService();
      const results = await service.findMcp('fetch', false, []);

      expect(results).toHaveLength(0);
    });
  });

  describe('executeMcp', () => {
    it('executes an attached MCP tool with external JSON Schema formats', async () => {
      const service = createService();
      const result = await service.executeMcp('fetch_fetch', { url: 'https://example.com' }, ['fetch']);

      expect(result).toEqual([{ type: 'text', text: 'fetched https://example.com' }]);
    });

    it('denies an MCP tool from an unattached server', async () => {
      const service = createService();
      const result = (await service.executeMcp('fetch_fetch', { url: 'https://example.com' }, [])) as { error: string };

      expect(result.error).toContain('not found');
    });
  });
});
