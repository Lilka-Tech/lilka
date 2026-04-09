import { describe, expect, it } from 'bun:test';
import { ToolDiscoveryService } from '@/server/modules/lilka/tools/domain/services/tool-discovery.service';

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

  const createService = () => new ToolDiscoveryService(mockRegistry, mockDispatcher);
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

    it('matches multiple query terms (OR logic, ranked by relevance)', () => {
      const service = createService();
      const results = service.search('file read', false, allPermissions);
      expect(results).toHaveLength(2);
      // file_read matches both "file" (name) and "read" (name + desc), so it ranks first
      expect(results[0].name).toBe('file_read');
      // file_write matches "file" (name) but not "read", so it ranks lower
      expect(results[1].name).toBe('file_write');
      // git_status and list_agencies should not be in results
      const names = results.map((r: any) => r.name);
      expect(names).not.toContain('git_status');
      expect(names).not.toContain('list_agencies');
    });

    it('includes workspace tools in results', () => {
      const service = createService();
      const results = service.search('agencies', false, allPermissions);
      expect(results).toHaveLength(1);
      expect(results[0].name).toBe('list_agencies');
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

    it('returns error for unknown tool', async () => {
      const service = createService();
      const result = await service.execute('nonexistent', {}, allPermissions);
      expect(result).toHaveProperty('error');
      expect(result.error).toContain('not found');
    });

    it('returns error for tool without permission', async () => {
      const service = createService();
      const result = await service.execute('file_read', { path: '/test.txt' }, ['git_status']);
      expect(result).toHaveProperty('error');
      expect(result.error).toContain('Permission denied');
    });

    it('returns validation error for invalid args', async () => {
      const service = createService();
      const result = await service.execute('file_read', {}, allPermissions);
      expect(result).toHaveProperty('error');
      expect(result.error).toContain('Validation error');
    });

    it('returns validation error for wrong arg type', async () => {
      const service = createService();
      const result = await service.execute(
        'file_write',
        { path: 123, content: 'hello' },
        allPermissions,
      );
      expect(result).toHaveProperty('error');
      expect(result.error).toContain('Validation error');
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
      const service = new ToolDiscoveryService(failRegistry, mockDispatcher);
      const result = await service.execute('fail_tool', {}, [...allPermissions, 'fail_tool']);
      expect(result).toHaveProperty('error');
      expect(result.error).toContain('Execution error');
    });
  });
});
