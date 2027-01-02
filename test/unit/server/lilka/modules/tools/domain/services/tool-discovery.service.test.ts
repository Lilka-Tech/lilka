import { describe, expect, it } from 'bun:test';
import { BadRequestException, ConflictException } from '@nestjs/common';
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

  it('invalidates Ajv validator cache by tool name and schema digest when a dotAgentsManaged tool schema changes mid-turn', async () => {
    const service = createService();
    const v1 = {
      name: 'dynamic_calc',
      description: 'Adds two numbers',
      group: 'bench',
      dotAgentsManaged: true,
      parametersSchema: {
        type: 'object',
        properties: { a: { type: 'number' }, b: { type: 'number' } },
        required: ['a', 'b'],
      },
      execute: async (args: { a: number; b: number }) => ({ result: args.a + args.b }),
    };

    const first = await service.execute('dynamic_calc', { a: 2, b: 3 }, ['dynamic_calc'], undefined, [], {
      customTools: new Map([['dynamic_calc', v1]]),
    });
    expect(first).toEqual({ result: 5 });

    const v2 = {
      name: 'dynamic_calc',
      description: 'Adds or multiplies two numbers',
      group: 'bench',
      dotAgentsManaged: true,
      parametersSchema: {
        type: 'object',
        properties: { a: { type: 'number' }, b: { type: 'number' }, op: { type: 'string', enum: ['add', 'mul'] } },
        required: ['a', 'b', 'op'],
      },
      execute: async (args: { a: number; b: number; op: 'add' | 'mul' }) => ({
        result: args.op === 'mul' ? args.a * args.b : args.a + args.b,
      }),
    };

    // Old args must fail validation against v2's schema instead of hitting v1's cached Ajv validator
    const staleAttempt = await service.execute('dynamic_calc', { a: 2, b: 3 }, ['dynamic_calc'], undefined, [], {
      customTools: new Map([['dynamic_calc', v2]]),
    });
    expect(staleAttempt).toMatchObject({
      success: false,
      code: 'TOOL_VALIDATION_ERROR',
      error: expect.stringContaining('op'),
    });

    const updatedAttempt = await service.execute('dynamic_calc', { a: 2, b: 3, op: 'mul' }, ['dynamic_calc'], undefined, [], {
      customTools: new Map([['dynamic_calc', v2]]),
    });
    expect(updatedAttempt).toEqual({ result: 6 });

    const validatorCache = (service as unknown as { validatorCache: WeakMap<object, unknown> }).validatorCache;
    expect(validatorCache).toBeInstanceOf(WeakMap);
    const compiledV1 = validatorCache.get(v1.parametersSchema);
    const compiledV2 = validatorCache.get(v2.parametersSchema);
    expect(typeof compiledV1).toBe('function');
    expect(typeof compiledV2).toBe('function');
    expect(compiledV1).not.toBe(compiledV2);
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

    it('returns all permitted tools when query is whitespace-only or wildcard', async () => {
      const service = createService();
      for (const q of ['   ', '*', '.*']) {
        const results = await service.search(q, false, allPermissions);
        expect(results).toHaveLength(5);
        const names = results.map((r: any) => r.name);
        expect(names).toContain('file_read');
        expect(names).toContain('file_write');
        expect(names).toContain('git_status');
        expect(names).toContain('run_shell');
        expect(names).toContain('list_agencies');
      }
    });

    it('returns empty array when empty query but no permissions', async () => {
      const service = createService();
      const results = await service.search('', false, []);
      expect(results).toHaveLength(0);
    });
  });

  describe('listCatalog', () => {
    it('lists permitted native and MCP groups sorted by priority and supports group filtering', async () => {
      const service = createService();
      const groupsOutcome = await service.listCatalog(['file_read', 'list_agencies', 'git_reset_hard'], { permittedMcpNames: ['fetch'] });
      expect(groupsOutcome.matchMode).toBe('groups');
      if (groupsOutcome.matchMode !== 'groups') return;
      expect(groupsOutcome.groups.map((g) => g.group)).toEqual(['workspace', 'git', 'system', 'mcp']);
      expect(groupsOutcome.totalGroups).toBe(4);
      expect(groupsOutcome.totalTools).toBe(4);

      const queriedGroups = await service.listCatalog(['file_read', 'list_agencies', 'git_reset_hard'], { permittedMcpNames: ['fetch'] }, { query: 'fetch' });
      expect(queriedGroups.matchMode).toBe('groups');
      if (queriedGroups.matchMode === 'groups') {
        expect(queriedGroups.groups[0].group).toBe('mcp');
      }

      const inGroup = await service.listCatalog(['file_read', 'file_write', 'git_reset_hard'], undefined, {
        group: 'system',
        format: 'typescript',
      });
      expect(inGroup.matchMode).toBe('catalog');
      if (inGroup.matchMode === 'groups') return;
      expect(inGroup.group).toBe('system');
      expect(inGroup.tools.map((t) => t.name)).toContain('file_read');
      expect(inGroup.tools.map((t) => t.name)).not.toContain('git_reset_hard');
      expect(inGroup.tools[0].signature).toContain('Promise<unknown>');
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

      expect(result).toEqual([{ ref: 'skill-1', id: 'skill-1', name: 'Allowed Skill', description: 'Visible to this agent', groupId: null, groupName: null }]);
    });

    it('exposes workspace/system catalog skills on list_skills({}) when caller has create_agent while honoring explicit scope="attached"', async () => {
      const catalogSkills = [
        { id: 'sys-1', name: 'Lilka Harness Engineer', description: 'Core harness guide' },
        { id: 'sys-2', name: 'Lilka Station Implementer', description: 'Work station protocol' },
        { id: 'sys-3', name: 'Lilka Station Quality Reviewer', description: 'Reviewer protocol' },
      ];
      const listSkillsTool = {
        name: 'list_skills',
        description: 'List installed skills',
        group: 'workspace',
        parametersSchema: {
          type: 'object',
          properties: {
            scope: { type: 'string', enum: ['attached', 'workspace'] },
            includeAll: { type: 'boolean' },
          },
        },
        execute: async () => catalogSkills,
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
      const attachedSkills = [{ id: 'sys-1', name: 'Lilka Harness Engineer', description: 'Core harness guide' }];

      // Agent with create_agent (e.g. lilkagent) sees full workspace/system skill catalog on list_skills({})
      const catalogResult = await service.execute('list_skills', {}, ['list_skills', 'create_agent'], undefined, [], { attachedSkills });
      expect(catalogResult).toEqual(catalogSkills);

      // Explicit scope: "attached" still returns only attached skills
      const attachedOnly = await service.execute('list_skills', { scope: 'attached' }, ['list_skills', 'create_agent'], undefined, [], { attachedSkills });
      expect(attachedOnly).toEqual([
        { ref: 'sys-1', id: 'sys-1', name: 'Lilka Harness Engineer', description: 'Core harness guide', groupId: null, groupName: null },
      ]);

      // Falls back to attachedSkills cleanly when no executable workspace lister is registered
      const serviceWithoutLister = createService();
      const fallback = await serviceWithoutLister.execute('list_skills', {}, ['list_skills', 'create_agent'], undefined, [], { attachedSkills });
      expect(fallback).toEqual([
        { ref: 'sys-1', id: 'sys-1', name: 'Lilka Harness Engineer', description: 'Core harness guide', groupId: null, groupName: null },
      ]);
    });

    it('normalizes read_skill and execute_skill_script ref aliases and validates schema before permission checks', async () => {
      const readSkillTool = {
        name: 'read_skill',
        description: 'Read a file from a skill',
        group: 'skills',
        parametersSchema: {
          type: 'object',
          properties: { ref: { type: 'string' }, path: { type: 'string' } },
          required: ['ref'],
          additionalProperties: false,
        },
        execute: async ({ ref }: { ref: string }) => ({ ref }),
      };
      const execScriptTool = {
        name: 'execute_skill_script',
        description: 'Run a skill script',
        group: 'skills',
        parametersSchema: {
          type: 'object',
          properties: { ref: { type: 'string' }, scriptName: { type: 'string' } },
          required: ['ref', 'scriptName'],
          additionalProperties: false,
        },
        execute: async ({ ref, scriptName }: { ref: string; scriptName: string }) => ({ ref, scriptName }),
      };
      const service = new ToolDiscoveryService(
        createPinoLoggerMock() as any,
        {
          ...mockRegistry,
          get: (name: string) => (name === 'read_skill' ? readSkillTool : name === 'execute_skill_script' ? execScriptTool : mockRegistry.get(name)),
          values: () => [...Object.values(registryTools), readSkillTool, execScriptTool],
        } as any,
        mockDispatcher,
        mockMcpToolClient,
      );
      const attachedSkills = [{ id: 'skill-meta', name: 'lilka-meta', description: 'Meta skill' }];
      const skillRefs = ['skill-meta', 'lilka-meta'];

      // Missing ref returns TOOL_VALIDATION_ERROR instead of Permission denied for skill ""
      const missingRef = await service.execute('read_skill', {}, ['read_skill'], undefined, skillRefs, { attachedSkills });
      expect(missingRef).toMatchObject({ success: false, code: 'TOOL_VALIDATION_ERROR' });

      // Alias normalization: name / skill / id -> ref
      expect(await service.execute('read_skill', { name: 'lilka-meta' }, ['read_skill'], undefined, skillRefs, { attachedSkills })).toEqual({
        ref: 'lilka-meta',
      });
      expect(await service.execute('read_skill', { skill: 'lilka-meta' }, ['read_skill'], undefined, skillRefs, { attachedSkills })).toEqual({
        ref: 'lilka-meta',
      });
      expect(
        await service.execute('execute_skill_script', { id: 'skill-meta', scriptName: 'check' }, ['execute_skill_script'], undefined, skillRefs, {
          attachedSkills,
        }),
      ).toEqual({ ref: 'skill-meta', scriptName: 'check' });

      // Genuine permission denial lists permitted skill names
      const denied = (await service.execute('read_skill', { ref: 'other-skill' }, ['read_skill'], undefined, skillRefs, { attachedSkills })) as {
        error: string;
      };
      expect(denied.error).toContain('Permission denied for skill "other-skill"');
      expect(denied.error).toContain('lilka-meta');
    });

    it('classifies ENOENT as TOOL_NOT_FOUND, surfaces HttpException payloads cleanly, and omits duplicate originalError', async () => {
      const enoentTool = {
        name: 'read_missing',
        description: 'Reads missing file',
        group: 'system',
        parametersSchema: { type: 'object', properties: {} },
        execute: async () => {
          throw new BadRequestException({ code: 'ENOENT', message: 'File or directory not found: "nope.ts"' });
        },
      };
      const conflictTool = {
        name: 'delete_busy',
        description: 'Deletes busy resource',
        group: 'system',
        parametersSchema: { type: 'object', properties: {} },
        execute: async () => {
          throw new ConflictException({ code: 'RESOURCE_IN_USE', message: 'Agent is referenced by Line A', references: [{ id: 'line-1' }] });
        },
      };
      const service = new ToolDiscoveryService(
        createPinoLoggerMock() as any,
        {
          ...mockRegistry,
          get: (name: string) => (name === 'read_missing' ? enoentTool : name === 'delete_busy' ? conflictTool : mockRegistry.get(name)),
          values: () => [...Object.values(registryTools), enoentTool, conflictTool],
        } as any,
        mockDispatcher,
        mockMcpToolClient,
      );

      const notFound = (await service.execute('read_missing', {}, ['read_missing'])) as Record<string, any>;
      expect(notFound.code).toBe('TOOL_NOT_FOUND');
      expect(notFound.error).toBe('Execution error: File or directory not found: "nope.ts"');
      expect(notFound.details.originalError).toBeUndefined();

      const conflict = (await service.execute('delete_busy', {}, ['delete_busy'])) as Record<string, any>;
      expect(conflict.code).toBe('TOOL_EXECUTION_ERROR');
      expect(conflict.error).toBe('Execution error: Agent is referenced by Line A');
      expect(conflict.details).toMatchObject({ tool: 'delete_busy', code: 'RESOURCE_IN_USE', references: [{ id: 'line-1' }] });
      expect(conflict.details.originalError).toBeUndefined();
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

    it('returns validation error with compact 1-line TypeScript expectedSignature for invalid args', async () => {
      const service = createService();
      const result = (await service.execute('file_read', {}, allPermissions)) as {
        code?: string;
        error: string;
        expectedSignature?: string;
        nextStep?: string;
      };
      expect(result.code).toBe('TOOL_VALIDATION_ERROR');
      expect(result.error).toContain('Validation error');
      expect(result.expectedSignature).toBe('file_read(args: { path: string }): Promise<unknown>');
      expect(result.nextStep).toContain('file_read(args: { path: string }): Promise<unknown>');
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

    it('validates arguments for MCP tools before executing and embeds expectedSignature on mismatch', async () => {
      const service = createService();
      const result = (await service.execute('fetch_fetch', {}, [], undefined, [], { permittedMcpNames: ['fetch'] })) as {
        code?: string;
        error: string;
        expectedSignature?: string;
        nextStep?: string;
      };

      expect(result.code).toBe('TOOL_VALIDATION_ERROR');
      expect(result.error).toContain('Validation error');
      expect(result.expectedSignature).toBe('fetch_fetch(args: { url: string }): Promise<unknown>');
      expect(result.nextStep).toContain('fetch_fetch(args: { url: string }): Promise<unknown>');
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

  describe('enhanced search engine integration & similarTools', () => {
    it('finds built-in tools via curated metadata synonyms without bloating descriptions', async () => {
      const service = createService();
      const results = await service.search('bash terminal', false, allPermissions);
      expect(results.map((r) => r.name)).toEqual(['run_shell']);
    });

    it('supports inline directives (group:, pack:, mcp:) and explicit options (group, mode, limit)', async () => {
      const service = createService();

      const byGroup = await service.search('group:git', false, destructiveGitPermissions);
      expect(byGroup.map((r) => r.name)).toEqual(['git_reset_hard']);

      const byPack = await service.search('pack:workspace agencies', false, allPermissions);
      expect(byPack.map((r) => r.name)).toEqual(['list_agencies']);

      const byMcp = await service.search('mcp:fetch', false, allPermissions, { permittedMcpNames: ['fetch', 'free-web-search'] });
      expect(byMcp.map((r) => r.name)).toEqual(['fetch_fetch']);

      const byRegex = await service.search('^file_(read|write)$', false, allPermissions, undefined, { mode: 'auto', limit: 1 });
      expect(byRegex).toHaveLength(1);
      expect(byRegex[0].name).toBe('file_read');
    });

    it('supports custom tags and aliases on customTools and reports matchMode via searchWithMeta', async () => {
      const service = createService();
      const custom = {
        name: 'deploy_preview',
        description: 'Publishes a preview environment',
        group: 'ops',
        tags: ['release', 'staging'],
        aliases: ['ship_preview'],
        parametersSchema: { type: 'object', properties: { branch: { type: 'string' } }, required: ['branch'] },
        execute: async () => ({ ok: true }),
      };

      const specific = await service.searchWithMeta('ship_preview', false, [...allPermissions, 'deploy_preview'], {
        customTools: new Map([['deploy_preview', custom]]),
      });
      expect(specific.matchMode).toBe('specific');
      expect(specific.tools.map((t) => t.name)).toEqual(['deploy_preview']);
      expect(specific.tools[0].requiredArguments).toEqual(['branch']);

      const broad = await service.searchWithMeta('publishes environment', false, [...allPermissions, 'deploy_preview'], {
        customTools: new Map([['deploy_preview', custom]]),
      });
      expect(broad.matchMode).toBe('broad');
      expect(broad.tools.map((t) => t.name)).toEqual(['deploy_preview']);

      const relaxed = await service.searchWithMeta('staging nonexistent_token', false, [...allPermissions, 'deploy_preview'], {
        customTools: new Map([['deploy_preview', custom]]),
      });
      expect(relaxed.matchMode).toBe('relaxed');
      expect(relaxed.tools.map((t) => t.name)).toEqual(['deploy_preview']);
    });

    it('includes similarTools (top 5) on unknown tool errors in execute() but not on permission denied', async () => {
      const service = createService();

      const unknown = (await service.execute('file_raed', {}, allPermissions)) as { error: string; similarTools?: string[] };
      expect(unknown.error).toContain('not found');
      expect(unknown.similarTools).toBeDefined();
      expect(unknown.similarTools).toContain('file_read');
      expect((unknown.similarTools ?? []).length).toBeLessThanOrEqual(5);

      const denied = (await service.execute('file_read', { path: '/a.txt' }, ['git_status'])) as { error: string; similarTools?: string[] };
      expect(denied.error).toContain('Permission denied');
      expect(denied.similarTools).toBeUndefined();
    });

    it('ignores server-injected __active* scope keys during strict additionalProperties validation while rejecting genuine unknown keys', async () => {
      const strictTool = {
        name: 'strict_create',
        description: 'Strict schema tool',
        group: 'harness-control',
        dotAgentsManaged: true,
        parametersSchema: {
          type: 'object',
          properties: { name: { type: 'string' } },
          required: ['name'],
          additionalProperties: false,
        },
        execute: async (args: Record<string, unknown>) => ({ ok: true, name: args.name }),
      };
      const service = new ToolDiscoveryService(
        createPinoLoggerMock() as any,
        {
          ...mockRegistry,
          get: (name: string) => (name === 'strict_create' ? strictTool : mockRegistry.get(name)),
          values: () => [...Object.values(registryTools), strictTool],
        } as any,
        mockDispatcher,
        mockMcpToolClient,
      );

      const allowed = await service.execute(
        'strict_create',
        {
          name: 'Impl',
          __activeProjectId: 'proj-1',
          __activeAgentId: 'agent-1',
          __activeConversationId: 'conv-1',
          __activeTaskId: 'task-1',
          __activeMemoryPrincipal: 'user-1',
        },
        ['strict_create'],
      );
      expect(allowed).toEqual({ ok: true, name: 'Impl' });

      const rejected = (await service.execute('strict_create', { name: 'Impl', __activeProjectId: 'proj-1', bogus: 123 }, ['strict_create'])) as {
        code?: string;
        error?: string;
      };
      expect(rejected.code).toBe('TOOL_VALIDATION_ERROR');
      expect(rejected.error).toContain('additional properties');
    });

    it('normalizes comment/content/text/message aliases to body for post_task_comment before schema validation', async () => {
      const received: Record<string, unknown>[] = [];
      const postCommentTool = {
        name: 'post_task_comment',
        description: 'Appends a durable collaboration note',
        group: 'agency-runtime',
        parametersSchema: {
          type: 'object',
          properties: { body: { type: 'string' } },
          required: ['body'],
        },
        execute: async (args: Record<string, unknown>) => {
          received.push(args);
          return { success: true };
        },
      };
      const service = createService();
      const customTools = new Map([['post_task_comment', postCommentTool]]);

      const res = await service.execute('post_task_comment', { comment: '  Benchmark rejected at -0.35%  ' }, ['post_task_comment'], undefined, [], {
        customTools,
      });

      expect(res).toEqual({ success: true });
      expect(received).toEqual([{ body: 'Benchmark rejected at -0.35%' }]);
    });
  });
});
