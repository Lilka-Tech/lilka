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
    git_reset_hard: {
      name: 'git_reset_hard',
      description: 'Reset repository to last commit',
      group: 'git',
      parametersSchema: { type: 'object', properties: {} },
      execute: async () => 'reset',
    },
    run_shell: {
      name: 'run_shell',
      description: 'Execute shell command',
      group: 'system',
      parametersSchema: {
        type: 'object',
        properties: { command: { type: 'string' } },
        required: ['command'],
      },
      execute: async () => 'shell ok',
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
    executeTool: async (name: string, args: Record<string, unknown>) => {
      const tool = registryTools[name as keyof typeof registryTools];
      if (!tool?.execute) throw new Error(`MCP tool "${name}" not found`);
      return tool.execute(args as never);
    },
  } as any;

  const createService = () => new ToolDiscoveryService(createPinoLoggerMock() as any, mockRegistry, mockDispatcher, mockMcpToolClient);
  it('lets the custom runtime validate rejected input so it can record the revision attempt', async () => {
    const service = createService();
    const attempts: unknown[] = [];
    const custom = {
      name: 'owned_custom',
      description: 'Owned revision',
      group: 'custom',
      parametersSchema: { type: 'object', properties: { mode: { type: 'string' } }, required: ['mode'] },
      execute: async (args: Record<string, unknown>) => {
        attempts.push(args);
        throw new Error('Custom tool input does not match the approved schema');
      },
    };
    const result = await service.execute(custom.name, { mode: 7 }, [custom.name], undefined, [], { customTools: new Map([[custom.name, custom]]) });
    expect(attempts).toEqual([{ mode: 7 }]);
    expect(result).toMatchObject({ error: expect.stringContaining('input does not match the approved schema') });
  });

  const allPermissions = ['file_read', 'file_write', 'git_status', 'run_shell', 'list_agencies'];
  const destructiveGitPermissions = [...allPermissions, 'git_reset_hard'];

  describe('search', async () => {
    it('finds tools by name keyword', async () => {
      const service = createService();
      const results = await service.search('file', false, allPermissions);
      expect(results).toHaveLength(2);
      expect(results.map((r: any) => r.name)).toContain('file_read');
      expect(results.map((r: any) => r.name)).toContain('file_write');
    });

    it('finds tools by description keyword', async () => {
      const service = createService();
      const results = await service.search('repository', false, allPermissions);
      expect(results).toHaveLength(1);
      expect(results[0].name).toBe('git_status');
    });

    it('returns name + description without schema by default', async () => {
      const service = createService();
      const results = await service.search('file_read', false, allPermissions);
      expect(results[0]).toHaveProperty('name');
      expect(results[0]).toHaveProperty('description');
      expect(results[0]).not.toHaveProperty('parameters');
    });

    it('returns schema when include_schema is true', async () => {
      const service = createService();
      const results = await service.search('file_read', true, allPermissions);
      expect(results[0]).toHaveProperty('parameters');
      expect(results[0].parameters).toHaveProperty('properties');
    });

    it('filters by agent permissions', async () => {
      const service = createService();
      const results = await service.search('file', false, ['file_read']);
      expect(results).toHaveLength(1);
      expect(results[0].name).toBe('file_read');
    });

    it('includes destructive git tools when permission is granted', async () => {
      const service = createService();
      const results = await service.search('', false, destructiveGitPermissions);

      expect(results.map((result) => result.name)).toContain('git_reset_hard');
    });

    it('returns empty array when no match', async () => {
      const service = createService();
      const results = await service.search('nonexistent_xyz', false, allPermissions);
      expect(results).toHaveLength(0);
    });

    it('is case-insensitive', async () => {
      const service = createService();
      const results = await service.search('FILE', false, allPermissions);
      expect(results).toHaveLength(2);
    });

    it('matches multiple query terms (AND logic, ranked by relevance)', async () => {
      const service = createService();
      const results = await service.search('file read', false, allPermissions);
      // AND logic: all terms must match — only file_read matches both "file" and "read"
      expect(results).toHaveLength(1);
      expect(results[0].name).toBe('file_read');
    });

    it('includes workspace tools in results', async () => {
      const service = createService();
      const results = await service.search('agencies', false, allPermissions);
      expect(results).toHaveLength(1);
      expect(results[0].name).toBe('list_agencies');
    });

    it('discovers skill catalog tools through discovery search', async () => {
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

      const results = await service.search('skill', true, [...allPermissions, 'search_skills']);

      expect(results.map((result) => result.name)).toContain('search_skills');
      expect(results.find((result) => result.name === 'search_skills')?.parameters).toHaveProperty('properties');
    });

    it('exposes attached MCP tools through general search', async () => {
      const service = createService();
      const results = await service.search('fetch', false, [], { permittedMcpNames: ['fetch'] });

      expect(results).toHaveLength(1);
      expect(results[0].name).toBe('fetch_fetch');
    });

    it('matches hyphenated MCP server names against normalized MCP tool prefixes', async () => {
      const service = createService();
      const results = await service.search('free-web-search', true, [], { permittedMcpNames: ['free-web-search'] });

      expect(results).toHaveLength(1);
      expect(results[0].name).toBe('free_web_search_search');
      expect(results[0].parameters).toHaveProperty('properties');
    });

    it('surfaces the attached MCP catalog when the query contains only MCP noise words', async () => {
      const service = createService();
      const results = await service.search('mcp server', false, [], { permittedMcpNames: ['fetch'] });

      expect(results.map((result) => result.name)).toContain('fetch_fetch');
    });

    it('merges native and MCP tools and keeps native tools first on empty search', async () => {
      const service = createService();
      const results = await service.search('', false, ['file_read'], { permittedMcpNames: ['fetch'] });

      expect(results.map((result) => result.name)).toEqual(['file_read', 'fetch_fetch']);
    });

    it('hides MCP tools shadowed by a permitted native tool with the same name', async () => {
      const shadowRegistry = {
        ...mockRegistry,
        get: (name: string) => (name === 'fetch_fetch' ? { ...registryTools.fetch_fetch, group: 'system' } : mockRegistry.get(name)),
        values: () => [...Object.values(registryTools).filter((tool) => tool.name !== 'fetch_fetch'), { ...registryTools.fetch_fetch, group: 'system' }],
      } as any;
      const service = new ToolDiscoveryService(createPinoLoggerMock() as any, shadowRegistry, mockDispatcher, mockMcpToolClient);

      const results = await service.search('fetch', false, ['fetch_fetch'], { permittedMcpNames: ['fetch'] });

      expect(results).toHaveLength(1);
      expect(results[0].name).toBe('fetch_fetch');
    });

    it('returns all permitted tools when query is empty', async () => {
      const service = createService();
      const results = await service.search('', false, allPermissions);
      expect(results).toHaveLength(5);
      const names = results.map((r: any) => r.name);
      expect(names).toContain('file_read');
      expect(names).toContain('file_write');
      expect(names).toContain('git_status');
      expect(names).toContain('run_shell');
      expect(names).toContain('list_agencies');
    });

    it('returns all permitted tools when query is whitespace-only', async () => {
      const service = createService();
      const results = await service.search('   ', false, allPermissions);
      expect(results).toHaveLength(5);
      const names = results.map((r: any) => r.name);
      expect(names).toContain('file_read');
      expect(names).toContain('file_write');
      expect(names).toContain('git_status');
      expect(names).toContain('run_shell');
      expect(names).toContain('list_agencies');
    });

    it('returns empty array when empty query but no permissions', async () => {
      const service = createService();
      const results = await service.search('', false, []);
      expect(results).toHaveLength(0);
    });
  });

  describe('execute', () => {
    it('executes a registry tool', async () => {
      const service = createService();
      const result = await service.execute('file_read', { path: '/test.txt' }, allPermissions);
      expect(result).toBe('content of /test.txt');
    });

    it('does not log raw tool args or secrets', async () => {
      const logger = createPinoLoggerMock();
      const service = new ToolDiscoveryService(logger as any, mockRegistry, mockDispatcher, mockMcpToolClient);

      await service.execute('file_read', { path: '/secret/project.txt', token: 'sk-supersecretvalue123456' }, allPermissions);

      const infoLogs = (logger.debug.mock.calls as unknown[][]).map((call) => String(call[0])).join('\n');
      expect(infoLogs).toContain('path:string');
      expect(infoLogs).toContain('token:<redacted>');
      expect(infoLogs).not.toContain('/secret/project.txt');
      expect(infoLogs).not.toContain('sk-supersecretvalue123456');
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

    it('limits list_skills execution to skills attached to the agent', async () => {
      const listSkillsTool = {
        name: 'list_skills',
        description: 'List installed skills',
        group: 'workspace',
        parametersSchema: { type: 'object', properties: {} },
        execute: async () => [{ id: 'global-skill', name: 'Global Skill', description: 'Should not be returned' }],
      };
      const service = new ToolDiscoveryService(
        createPinoLoggerMock() as any,
        mockRegistry,
        {
          has: (name: string) => name === 'list_skills',
          getSchema: (name: string) => (name === 'list_skills' ? listSkillsTool : null),
          execute: async () => listSkillsTool.execute(),
          listAll: () => [listSkillsTool],
        } as any,
        mockMcpToolClient,
      );

      const result = await service.execute('list_skills', {}, ['list_skills'], undefined, [], {
        attachedSkills: [{ id: 'skill-1', name: 'Allowed Skill', description: 'Visible to this agent' }],
      });

      expect(result).toEqual([{ id: 'skill-1', name: 'Allowed Skill', description: 'Visible to this agent', groupId: null, groupName: null }]);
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

    it('executes destructive git tools when permission is granted', async () => {
      const service = createService();
      const result = await service.execute('git_reset_hard', {}, destructiveGitPermissions);

      expect(result).toBe('reset');
    });

    it('executes shell commands with destructive git operations when run_shell is permitted', async () => {
      const service = createService();
      const result = await service.execute('run_shell', { command: 'git reset --hard' }, allPermissions);

      expect(result).toBe('shell ok');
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

    it('executes MCP tools through the same execute path when the server is attached', async () => {
      const service = createService();
      const result = await service.execute('fetch_fetch', { url: 'https://example.com' }, [], undefined, [], { permittedMcpNames: ['fetch'] });

      expect(result).toEqual([{ type: 'text', text: 'fetched https://example.com' }]);
    });

    it('denies MCP tools from unattached servers through the same execute path', async () => {
      const service = createService();
      const result = (await service.execute('fetch_fetch', { url: 'https://example.com' }, [], undefined, [], { permittedMcpNames: [] })) as {
        error: string;
      };

      expect(result.error).toContain('not available');
    });

    it('validates arguments for MCP tools before executing', async () => {
      const service = createService();
      const result = (await service.execute('fetch_fetch', {}, [], undefined, [], { permittedMcpNames: ['fetch'] })) as {
        error: string;
      };

      expect(result.error).toContain('Validation error');
    });

    it('keeps native discovery working when the MCP catalog fails', async () => {
      const failingMcpClient = {
        ...mockMcpToolClient,
        listTools: async () => {
          throw new Error('mcp catalog unavailable');
        },
      };
      const service = new ToolDiscoveryService(createPinoLoggerMock() as any, mockRegistry, mockDispatcher, failingMcpClient as any);

      const results = await service.search('file', false, allPermissions, { permittedMcpNames: ['fetch'] });

      expect(results.map((result) => result.name)).toEqual(['file_read', 'file_write']);
    });

    it('passes the owning MCP id when executing a discovered tool', async () => {
      const calls: Array<{ name: string; mcpId?: string }> = [];
      const client = {
        listTools: async () => [
          { ...registryTools.fetch_fetch, mcpId: 'mcp-fetch', mcpName: 'fetch' },
          { ...registryTools.free_web_search_search, mcpId: 'mcp-free', mcpName: 'free-web-search' },
        ],
        executeTool: async (name: string, _args: Record<string, unknown>, _signal?: AbortSignal, mcpId?: string) => {
          calls.push({ name, mcpId });
          return { ok: true };
        },
      };
      const service = new ToolDiscoveryService(createPinoLoggerMock() as any, mockRegistry, mockDispatcher, client as any);

      await service.execute('fetch_fetch', { url: 'https://example.com' }, [], undefined, [], { permittedMcpNames: ['fetch', 'free-web-search'] });

      expect(calls).toEqual([{ name: 'fetch_fetch', mcpId: 'mcp-fetch' }]);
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

    describe('searchAttachedSkills', () => {
      const attachedSkills = [
        { id: 'installed:skill-1', name: 'Browser', description: 'Automate browser tasks', files: [{ path: 'SKILL.md' }] },
        { id: 'installed:skill-2', name: 'Research', description: 'Deep research workflows' },
      ];

      it('returns attached skills matching the query without hitting the registry', async () => {
        const service = createService();

        const result = await service.execute('search_skills', { query: 'browser' }, ['search_skills'], undefined, ['installed:skill-1', 'installed:skill-2'], {
          attachedSkills,
        });

        expect(result).toEqual([
          {
            ref: 'installed:skill-1',
            id: 'installed:skill-1',
            name: 'Browser',
            description: 'Automate browser tasks',
            files: ['SKILL.md'],
          },
        ]);
      });

      it('returns all attached skills when the query is empty', async () => {
        const service = createService();

        const result = await service.execute('search_skills', { query: '' }, ['search_skills'], undefined, ['installed:skill-1', 'installed:skill-2'], {
          attachedSkills,
        });

        expect(result).toEqual([
          {
            ref: 'installed:skill-1',
            id: 'installed:skill-1',
            name: 'Browser',
            description: 'Automate browser tasks',
            files: ['SKILL.md'],
          },
          {
            ref: 'installed:skill-2',
            id: 'installed:skill-2',
            name: 'Research',
            description: 'Deep research workflows',
            files: [],
          },
        ]);
      });

      it('matches attached skills by description terms', async () => {
        const service = createService();

        const result = await service.execute(
          'search_skills',
          { query: 'research workflows' },
          ['search_skills'],
          undefined,
          ['installed:skill-1', 'installed:skill-2'],
          { attachedSkills },
        );

        expect(result).toEqual([
          {
            ref: 'installed:skill-2',
            id: 'installed:skill-2',
            name: 'Research',
            description: 'Deep research workflows',
            files: [],
          },
        ]);
      });

      it('denies search_skills when permission is missing', async () => {
        const service = createService();

        const result = (await service.execute('search_skills', { query: 'browser' }, [], undefined, ['installed:skill-1'], {
          attachedSkills,
        })) as { error: string };

        expect(result.error).toContain('Permission denied');
      });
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

    it('does not log raw MCP args or bearer tokens', async () => {
      const logger = createPinoLoggerMock();
      const service = new ToolDiscoveryService(logger as any, mockRegistry, mockDispatcher, mockMcpToolClient);

      await service.executeMcp('fetch_fetch', { url: 'https://example.com/private', authorization: 'Bearer abcdefghijklmnopqrstuvwxyz' }, ['fetch']);

      const infoLogs = (logger.debug.mock.calls as unknown[][]).map((call) => String(call[0])).join('\n');
      expect(infoLogs).toContain('url:string');
      expect(infoLogs).toContain('authorization:<redacted>');
      expect(infoLogs).not.toContain('https://example.com/private');
      expect(infoLogs).not.toContain('abcdefghijklmnopqrstuvwxyz');
    });

    it('denies an MCP tool from an unattached server', async () => {
      const service = createService();
      const result = (await service.executeMcp('fetch_fetch', { url: 'https://example.com' }, [])) as { error: string };

      expect(result.error).toContain('not found');
    });
  });

  describe('stream-intercepted verbs', () => {
    const bridgeTool = {
      name: 'inspect_subagent_delivery',
      description: 'Read a delivery receipt',
      group: 'ai',
      parametersSchema: { type: 'object', properties: { subagentId: { type: 'string' }, receiptId: { type: 'string' } } },
      execute: async (args: Record<string, unknown>) => ({ bridged: args }),
    };
    const registryWithBridge = {
      ...mockRegistry,
      get: (name: string) => (name === bridgeTool.name ? bridgeTool : mockRegistry.get(name)),
      values: () => [...Object.values(registryTools), bridgeTool],
    } as any;

    it('prefers a DotAgents bridge over the native interceptor', async () => {
      const executed: Array<[string, Record<string, unknown>]> = [];
      const service = new ToolDiscoveryService(createPinoLoggerMock() as any, registryWithBridge, mockDispatcher, mockMcpToolClient);

      const result = await service.execute(bridgeTool.name, { subagentId: 'child', receiptId: 'receipt' }, [bridgeTool.name], undefined, [], {
        subagentDiscovery: { executeSubagent: async (name, args) => executed.push([name, args]) },
      });

      expect(result).toEqual({ bridged: { subagentId: 'child', receiptId: 'receipt' } });
      expect(executed).toEqual([]);
    });

    it('keeps the native interceptor when no bridge executor is registered', async () => {
      const executed: Array<[string, Record<string, unknown>]> = [];
      const service = createService();

      const result = await service.execute('ask_parent', { question: 'next?' }, ['ask_parent'], undefined, [], {
        subagentDiscovery: {
          executeSubagent: async (name, args) => {
            executed.push([name, args]);
            return { text: 'answered' };
          },
        },
      });

      expect(result).toEqual({ text: 'answered' });
      expect(executed).toEqual([['ask_parent', { question: 'next?' }]]);
    });
  });
});
