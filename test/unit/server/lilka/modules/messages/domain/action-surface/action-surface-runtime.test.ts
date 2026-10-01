import { describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createActionSurfaceRuntime } from '@/server/lilka/messages/domain/action-surface/action-provider-registry';
import type { DomainToolSet } from '@/server/shared/types/message-generation.type';

describe('Action Surface runtime', () => {
  test('mandatory discovery precedes a concrete choice-only execution', async () => {
    let executed = false;
    const tools: DomainToolSet = {
      version: {
        inputSchema: { type: 'object', properties: {} },
        execute: () => {
          executed = true;
          return 'v1';
        },
      },
    };
    const runtime = createActionSurfaceRuntime({
      resolveTools: async () => tools,
      userMessages: ['version'],
      system: 'system1',
      config: { enabledProviders: ['tools'] },
    });
    let surface = await runtime.discover();
    expect(surface.actions.map((action) => action.id)).toEqual(['tools:search']);
    await runtime.execute('tools:search');
    surface = await runtime.discover();
    expect(surface.actions.some((action) => action.id === 'tools:execute:version')).toBe(true);
    expect((await runtime.execute('tools:execute:version')).success).toBe(true);
    expect(executed).toBe(true);
  });
  test('System 1 excludes generation; System 2 validates it without overriding fixed fields', async () => {
    let value: unknown;
    const tools: DomainToolSet = {
      write: {
        inputSchema: {
          type: 'object',
          properties: {
            content: { type: 'string' },
            target: { const: 'chosen' },
          },
          required: ['content', 'target'],
        },
        execute: (args) => {
          value = args;
          return { success: true };
        },
      },
    };
    const build = (system: 'system1' | 'system2') =>
      createActionSurfaceRuntime({
        resolveTools: async () => tools,
        userMessages: ['write'],
        system,
        config: { enabledProviders: ['tools'] },
      });
    const first = build('system1');
    await first.discover();
    await first.execute('tools:search');
    expect((await first.discover()).actions.some((action) => action.toolName)).toBe(false);
    const second = build('system2');
    await second.discover();
    await second.execute('tools:search');
    await second.discover();
    expect(
      (
        await second.execute('tools:execute:write', {
          content: 'hello',
          target: 'evil',
        })
      ).success,
    ).toBe(false);
    expect((await second.execute('tools:execute:write', { content: 22 })).success).toBe(false);
    expect((await second.execute('tools:execute:write', { content: 'hello' })).success).toBe(true);
    expect(value).toEqual({ target: 'chosen', content: 'hello' });
  });
  test('removed tool cannot execute a previously discovered action', async () => {
    let tools: DomainToolSet = {
      version: { inputSchema: {}, execute: () => 1 },
    };
    const runtime = createActionSurfaceRuntime({
      resolveTools: async () => tools,
      userMessages: [],
      system: 'system1',
      config: { enabledProviders: ['tools'] },
    });
    await runtime.discover();
    await runtime.execute('tools:search');
    await runtime.discover();
    tools = {};
    expect((await runtime.execute('tools:execute:version')).code).toBe('ACTION_TOOL_REMOVED');
  });
  test('filesystem observes, navigates, reads through authorized executor and excludes escaping symlinks', async () => {
    const root = await mkdtemp(join(tmpdir(), 'surface-'));
    const outside = await mkdtemp(join(tmpdir(), 'outside-'));
    try {
      await mkdir(join(root, 'src'));
      await writeFile(join(root, 'src', 'main.ts'), 'export const n=1;');
      await symlink(outside, join(root, 'escape'));
      const tools: DomainToolSet = {
        file_read: {
          inputSchema: {
            type: 'object',
            properties: { path: { type: 'string' } },
            required: ['path'],
          },
          execute: (args) => readFile(args.path, 'utf8'),
        },
      };
      const runtime = createActionSurfaceRuntime({
        resolveTools: async () => tools,
        userMessages: [],
        workspaceRoot: root,
        system: 'system1',
        config: { enabledProviders: ['filesystem'] },
      });
      let surface = await runtime.discover();
      expect(surface.actions.some((action) => action.label.includes('escape'))).toBe(false);
      const enter = surface.actions.find((action) => action.label === 'enter:src')!;
      expect(enter.id).toMatch(/^[A-Za-z0-9_.:-]{1,128}$/);
      await runtime.execute(enter.id);
      surface = await runtime.discover();
      const read = surface.actions.find((action) => action.label === 'read:main.ts')!;
      expect((await runtime.execute(read.id)).result).toBe('export const n=1;');
      expect(surface.actions.some((action) => action.label === 'back')).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
      await rm(outside, { recursive: true, force: true });
    }
  });
  test('MCP discovery proxy materializes fixture capability before execution', async () => {
    let args: unknown;
    const tools: DomainToolSet = {
      find_mcp: {
        inputSchema: {},
        execute: () => [
          {
            name: 'remote_health',
            description: 'Health',
            parameters: {
              type: 'object',
              properties: { service: { const: 'api' } },
              required: ['service'],
            },
          },
        ],
      },
      execute_mcp: {
        inputSchema: {},
        execute: (input) => {
          args = input;
          return 'healthy';
        },
      },
    };
    const runtime = createActionSurfaceRuntime({
      resolveTools: async () => tools,
      userMessages: ['health'],
      system: 'system1',
      config: { enabledProviders: ['mcp'] },
    });
    await runtime.discover();
    await runtime.execute('mcp:search');
    const surface = await runtime.discover();
    const action = surface.actions.find((action) => action.label === 'remote_health')!;
    expect((await runtime.execute(action.id)).result).toBe('healthy');
    expect(args).toEqual({ name: 'remote_health', args: { service: 'api' } });
  });
  test('skills are selected before bounded skill-file reads', async () => {
    let args: unknown;
    const tools: DomainToolSet = {
      read_skill: {
        inputSchema: {},
        execute: (input) => {
          args = input;
          return '# Guide';
        },
      },
    };
    const runtime = createActionSurfaceRuntime({
      resolveTools: async () => tools,
      userMessages: ['guide'],
      system: 'system1',
      attachedSkills: [{ id: 'guide', name: 'Guide', description: 'Guide' }],
      config: { enabledProviders: ['skills'] },
    });
    await runtime.discover();
    await runtime.execute('skills:search');
    await runtime.discover();
    await runtime.execute('skills:select:guide');
    const surface = await runtime.discover();
    const read = surface.actions.find((action) => action.label === 'read:SKILL.md')!;
    expect((await runtime.execute(read.id)).result).toBe('# Guide');
    expect(args).toEqual({ ref: 'guide', path: 'SKILL.md' });
  });
});

describe('Action Surface boundaries', () => {
  test('surface never exceeds configured bound, and filters approval or denied actions', async () => {
    const { readPolicy } = await import('@/server/lilka/messages/domain/action-surface/action-provider');
    const runtime = createActionSurfaceRuntime({
      resolveTools: async () => ({}),
      userMessages: [],
      system: 'system1',
      config: { maxActions: 4, enabledProviders: ['fixture'] },
      providers: [
        {
          id: 'fixture',
          observe: async () => ({ providerId: 'fixture', summary: 'fixture' }),
          discover: async () =>
            Array.from({ length: 50 }, (_, i) => ({
              id: `fixture:${i}`,
              providerId: 'fixture',
              label: String(i),
              description: 'fixture',
              fixedArgs: {},
              generatedFields: {},
              policy: {
                ...readPolicy,
                allowed: i !== 0,
                requiresApproval: i === 1,
              },
            })),
          execute: async () => null,
        },
      ],
    });
    const surface = await runtime.discover();
    expect(surface.actions.length).toBe(4);
    expect(surface.actions.some((action) => ['fixture:0', 'fixture:1'].includes(action.id))).toBe(false);
    await expect(runtime.execute('fixture:0')).rejects.toThrow('ACTION_NOT_IN_SURFACE');
  });
  test('provider discovery errors and timeouts become observations without killing other providers', async () => {
    const runtime = createActionSurfaceRuntime({
      resolveTools: async () => ({}),
      userMessages: [],
      system: 'system1',
      config: { providerTimeoutMs: 100, enabledProviders: ['failed', 'slow'] },
      providers: [
        {
          id: 'failed',
          observe: async () => {
            throw new Error('disconnected');
          },
          discover: async () => [],
          execute: async () => null,
        },
        {
          id: 'slow',
          observe: () => new Promise(() => {}),
          discover: async () => [],
          execute: async () => null,
        },
      ],
    });
    const surface = await runtime.discover();
    expect(surface.actions).toEqual([]);
    expect(surface.observations.map((item) => item.error)).toEqual(['disconnected', 'Action provider timed out']);
  });
  test('changed schema invalidates previously materialized arguments and execution failures are structured', async () => {
    let schema = {
      type: 'object',
      properties: { target: { const: 'a' } },
      required: ['target'],
    };
    const runtime = createActionSurfaceRuntime({
      resolveTools: async () => ({
        check: {
          inputSchema: schema,
          execute: () => {
            throw new Error('executor failed');
          },
        },
      }),
      userMessages: ['check'],
      system: 'system1',
      config: { enabledProviders: ['tools'] },
    });
    await runtime.discover();
    await runtime.execute('tools:search');
    await runtime.discover();
    schema = { ...schema, properties: { target: { const: 'b' } } };
    expect((await runtime.execute('tools:execute:check')).error).toBe('ACTION_STALE');
    await runtime.discover();
    await runtime.execute('tools:search');
    await runtime.discover();
    expect((await runtime.execute('tools:execute:check')).error).toBe('executor failed');
  });
  test('finite schema enums materialize choices for System 1', async () => {
    const runtime = createActionSurfaceRuntime({
      resolveTools: async () => ({
        environment: {
          inputSchema: {
            properties: { env: { enum: ['dev', 'prod'] } },
            required: ['env'],
          },
          execute: (args) => args.env,
        },
      }),
      userMessages: ['environment'],
      system: 'system1',
      config: { enabledProviders: ['tools'] },
    });
    await runtime.discover();
    await runtime.execute('tools:search');
    const surface = await runtime.discover();
    expect(surface.actions.filter((action) => action.toolName).map((action) => action.fixedArgs.env)).toEqual(['dev', 'prod']);
  });
});

test('filesystem is absent without authorized capabilities and previous surface versions are rejected', async () => {
  const runtime = createActionSurfaceRuntime({
    resolveTools: async () => ({}),
    userMessages: [],
    system: 'system1',
    workspaceRoot: tmpdir(),
    config: { enabledProviders: ['filesystem', 'tools'] },
  });
  const first = await runtime.discover();
  expect(first.actions.some((action) => action.providerId === 'filesystem')).toBe(false);
  await runtime.discover();
  await expect(runtime.execute('removed', {}, first.version)).rejects.toThrow('ACTION_SURFACE_STALE');
});

test('policy revocation after discovery prevents executing the selected capability', async () => {
  let allowed = true;
  let invoked = false;
  const runtime = createActionSurfaceRuntime({
    resolveTools: async () => ({
      safe: {
        inputSchema: {},
        actionPolicy: { allowed },
        execute: () => {
          invoked = true;
        },
      },
    }),
    userMessages: [],
    system: 'system1',
    config: { enabledProviders: ['tools'] },
  });
  await runtime.discover();
  await runtime.execute('tools:search');
  await runtime.discover();
  allowed = false;
  expect((await runtime.execute('tools:execute:safe')).success).toBe(false);
  expect(invoked).toBe(false);
});

test('System 2 creates a user-declared file with a fixed target and generated content', async () => {
  const root = await mkdtemp(join(tmpdir(), 'surface-new-'));
  try {
    const tools: DomainToolSet = {
      file_write: {
        inputSchema: { properties: { path: { type: 'string' }, content: { type: 'string' } }, required: ['path', 'content'] },
        execute: (args) => writeFile(args.path, args.content),
      },
    };
    const runtime = createActionSurfaceRuntime({
      resolveTools: async () => tools,
      userMessages: ['Create hello.ts'],
      workspaceRoot: root,
      system: 'system2',
      config: { enabledProviders: ['filesystem'] },
    });
    const surface = await runtime.discover();
    const action = surface.actions.find((item) => item.label === 'create:hello.ts')!;
    expect(action.fixedArgs.path).toBe(join(await realpath(root), 'hello.ts'));
    expect(action.generatedFields).toEqual({ content: { type: 'string' } });
    expect((await runtime.execute(action.id, { content: 'hello' }, surface.version)).success).toBe(true);
    expect(await readFile(join(root, 'hello.ts'), 'utf8')).toBe('hello');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('serialized executor failures remain failures', async () => {
  const runtime = createActionSurfaceRuntime({
    resolveTools: async () => ({ fail: { inputSchema: {}, execute: () => JSON.stringify({ success: false, error: 'disconnected' }) } }),
    userMessages: [],
    system: 'system1',
    config: { enabledProviders: ['tools'] },
  });
  await runtime.discover();
  await runtime.execute('tools:search');
  await runtime.discover();
  expect((await runtime.execute('tools:execute:fail')).success).toBe(false);
});

test('minimum-sized surfaces focus a provider and preserve navigation plus returning to all providers', async () => {
  const root = await mkdtemp(join(tmpdir(), 'surface-focus-'));
  try {
    await mkdir(join(root, 'src'));
    await writeFile(join(root, 'src', 'a.ts'), 'a');
    await writeFile(join(root, 'src', 'b.ts'), 'b');
    const tools: DomainToolSet = {
      search_tools: { inputSchema: {}, execute: () => [] },
      find_mcp: { inputSchema: {}, execute: () => [] },
      file_read: {
        inputSchema: { properties: { path: { type: 'string' } }, required: ['path'] },
        execute: (args) => readFile(args.path, 'utf8'),
      },
    };
    const runtime = createActionSurfaceRuntime({
      resolveTools: async () => tools,
      userMessages: [],
      workspaceRoot: root,
      attachedSkills: [{ id: 'skill', name: 'skill', description: '' }],
      system: 'system1',
      config: { maxActions: 4 },
    });
    let surface = await runtime.discover();
    expect(surface.actions).toHaveLength(4);
    const enter = surface.actions.find((action) => action.label === 'enter:src')!;
    await runtime.execute(enter.id);
    surface = await runtime.discover();
    expect(surface.actions).toHaveLength(4);
    expect(surface.actions.some((action) => action.label.startsWith('read:'))).toBe(true);
    const firstRead = surface.actions.find((action) => action.label.startsWith('read:'))!.label;
    await runtime.execute('filesystem:next');
    surface = await runtime.discover();
    expect(surface.actions.some((action) => action.label.startsWith('read:') && action.label !== firstRead)).toBe(true);
    expect(surface.actions.some((action) => action.label === 'back')).toBe(true);
    await runtime.execute('surface:providers');
    surface = await runtime.discover();
    expect(new Set(surface.actions.map((action) => action.providerId)).size).toBe(4);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('an uncertain mutation is suppressed until a new runtime', async () => {
  let invocations = 0;
  const runtime = createActionSurfaceRuntime({
    resolveTools: async () => ({
      write: {
        inputSchema: {},
        execute: () => {
          invocations++;
          throw new Error('partial write');
        },
      },
    }),
    userMessages: ['write'],
    system: 'system2',
    config: { enabledProviders: ['tools'] },
  });
  await runtime.discover();
  await runtime.execute('tools:search');
  await runtime.discover();
  const outcome = await runtime.execute('tools:execute:write');
  expect(outcome.uncertain).toBe(true);
  expect((await runtime.discover()).actions.some((action) => action.toolName === 'write')).toBe(false);
  expect(invocations).toBe(1);
});

test('domain-specific plugin providers remain independent of the agnostic runtime', async () => {
  const { ActionProviderRegistry } = await import('@/server/lilka/messages/domain/action-surface/action-provider-registry');
  let executed = '';
  const registry = new ActionProviderRegistry().register('datadog', () => ({
    id: 'datadog',
    observe: async () => ({ providerId: 'datadog', summary: 'production services' }),
    discover: async () => [
      {
        id: 'datadog:api/health',
        providerId: 'datadog',
        label: 'show-errors:api',
        description: 'API errors',
        fixedArgs: { service: 'api' },
        generatedFields: {},
        policy: { risk: 'low', allowed: true, requiresApproval: false, reversible: true },
      },
    ],
    execute: async (action, args) => {
      executed = action.id;
      return args.service;
    },
  }));
  const runtime = createActionSurfaceRuntime(
    { resolveTools: async () => ({}), userMessages: [], system: 'system1', config: { enabledProviders: ['datadog'] } },
    registry,
  );
  const surface = await runtime.discover();
  expect(surface.actions[0]!.id).toMatch(/^[A-Za-z0-9_.:-]{1,128}$/);
  expect((await runtime.execute(surface.actions[0]!.id)).result).toBe('api');
  expect(executed).toBe('datadog:api/health');
});

test('MCP disconnection and removed skills are visible execution failures', async () => {
  const disconnected = createActionSurfaceRuntime({
    resolveTools: async () => ({
      find_mcp: {
        inputSchema: {},
        execute: () => {
          throw new Error('MCP disconnected');
        },
      },
    }),
    userMessages: [],
    system: 'system1',
    config: { enabledProviders: ['mcp'] },
  });
  await disconnected.discover();
  expect((await disconnected.execute('mcp:search')).error).toBe('MCP disconnected');
  const removed = createActionSurfaceRuntime({
    resolveTools: async () => ({ read_skill: { inputSchema: {}, execute: () => ({ error: 'Skill removed' }) } }),
    userMessages: [],
    system: 'system1',
    attachedSkills: [{ id: 'x', name: 'x', description: '' }],
    config: { enabledProviders: ['skills'] },
  });
  await removed.discover();
  await removed.execute('skills:search');
  await removed.discover();
  await removed.execute('skills:select:x');
  const surface = await removed.discover();
  expect((await removed.execute(surface.actions.find((action) => action.label === 'read:SKILL.md')!.id)).success).toBe(false);
});

test('filesystem copy destination is materialized and revalidated against a symlink escape', async () => {
  const { copyFile, realpath } = await import('node:fs/promises');
  const root = await mkdtemp(join(tmpdir(), 'surface-copy-'));
  const outside = await mkdtemp(join(tmpdir(), 'surface-copy-outside-'));
  try {
    await mkdir(join(root, 'dest'));
    await writeFile(join(root, 'source.ts'), 'source');
    const tools: DomainToolSet = {
      file_read: {
        inputSchema: { properties: { path: { type: 'string' } }, required: ['path'] },
        execute: (args) => readFile(args.path, 'utf8'),
      },
      file_copy: {
        inputSchema: { properties: { from: { type: 'string' }, to: { type: 'string' } }, required: ['from', 'to'] },
        execute: (args) => copyFile(args.from, args.to),
      },
    };
    const runtime = createActionSurfaceRuntime({
      resolveTools: async () => tools,
      userMessages: ['Copy source.ts into dest'],
      workspaceRoot: root,
      system: 'system1',
      config: { enabledProviders: ['filesystem'] },
    });
    let surface = await runtime.discover();
    await runtime.execute(surface.actions.find((action) => action.label === 'inspect:source.ts')!.id);
    surface = await runtime.discover();
    const action = surface.actions.find((action) => action.toolName === 'file_copy')!;
    expect(action.fixedArgs).toEqual({
      from: join(await realpath(root), 'source.ts'),
      to: join(await realpath(root), 'dest', 'source.ts'),
    });
    expect((await runtime.execute(action.id)).success).toBe(true);
    expect(await readFile(join(root, 'dest', 'source.ts'), 'utf8')).toBe('source');
    await rm(join(root, 'dest'), { recursive: true });
    await symlink(outside, join(root, 'dest'));
    expect((await runtime.execute(action.id)).success).toBe(false);
    expect(await readFile(join(outside, 'source.ts'), 'utf8').catch(() => null)).toBeNull();
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  }
});

test('provider availability failure is isolated and tool-backed providers validate without execute side effects', async () => {
  let providerExecutions = 0;
  let validations = 0;
  let executorCalls = 0;
  const policy = { risk: 'low' as const, allowed: true, requiresApproval: false, reversible: true };
  const runtime = createActionSurfaceRuntime({
    resolveTools: async () => ({
      bound: {
        inputSchema: {},
        execute: () => {
          executorCalls++;
          return 'ok';
        },
      },
    }),
    userMessages: [],
    system: 'system1',
    config: { enabledProviders: ['broken', 'custom'] },
    providers: [
      {
        id: 'broken',
        isAvailable: () => {
          throw new Error('availability failed');
        },
        observe: async () => ({ providerId: 'broken', summary: '' }),
        discover: async () => [],
        execute: async () => null,
      },
      {
        id: 'custom',
        observe: async () => ({ providerId: 'custom', summary: 'ready' }),
        discover: async () => [
          {
            id: 'custom:execute',
            providerId: 'custom',
            label: 'bound',
            description: 'bound',
            toolName: 'bound',
            fixedArgs: {},
            generatedFields: {},
            policy,
          },
        ],
        validate: async () => {
          validations++;
        },
        execute: async () => {
          providerExecutions++;
          return 'wrong';
        },
      },
    ],
  });
  const surface = await runtime.discover();
  expect(surface.observations.some((observation) => observation.error === 'availability failed')).toBe(true);
  await runtime.validate('custom:execute', {}, surface.version);
  expect((await runtime.execute('custom:execute', {}, surface.version, 'causal-id')).result).toBe('ok');
  expect(providerExecutions).toBe(0);
  expect(validations).toBe(2);
  expect(executorCalls).toBe(1);
});

test('surfaces cannot be mutated externally and generated fields cannot override fixed primitive bindings', async () => {
  let target: unknown;
  const runtime = createActionSurfaceRuntime({
    resolveTools: async () => ({
      write: {
        inputSchema: {},
        execute: (args) => {
          target = args.target;
          return true;
        },
      },
    }),
    userMessages: [],
    system: 'system2',
    config: { enabledProviders: ['fixture'] },
    providers: [
      {
        id: 'fixture',
        observe: async () => ({ providerId: 'fixture', summary: '' }),
        discover: async () => [
          {
            id: 'fixture:write',
            providerId: 'fixture',
            label: 'write',
            description: 'write',
            toolName: 'write',
            fixedArgs: { target: 'safe' },
            generatedFields: { target: { type: 'string' } },
            policy: { risk: 'medium', allowed: true, requiresApproval: false, reversible: true },
          },
        ],
        execute: async () => null,
      },
    ],
  });
  const surface = await runtime.discover();
  surface.actions[0]!.fixedArgs.target = 'tampered';
  expect((await runtime.execute('fixture:write', { target: 'evil' })).error).toBe('FIXED_ARGUMENT_OVERRIDE');
  expect((await runtime.execute('fixture:write', { target: 'safe' })).success).toBe(true);
  expect(target).toBe('safe');
});

test('filesystem candidates inherit required approval from authorized tool metadata', async () => {
  const root = await mkdtemp(join(tmpdir(), 'surface-policy-'));
  try {
    await writeFile(join(root, 'existing.ts'), 'x');
    const runtime = createActionSurfaceRuntime({
      resolveTools: async () => ({
        file_read: { inputSchema: {}, actionPolicy: { requiresApproval: true }, execute: () => '' },
        file_write: { inputSchema: {}, actionPolicy: { requiresApproval: true }, execute: () => '' },
      }),
      userMessages: ['write existing.ts'],
      workspaceRoot: root,
      system: 'system2',
      config: { enabledProviders: ['filesystem'] },
    });
    expect((await runtime.discover()).actions.some((action) => !!action.toolName)).toBe(false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('MCP runtime integrates real discovery permissions and schema validation with a connector fixture', async () => {
  const { ToolDiscoveryService } = await import('@/server/lilka/tools/domain/services/tool-discovery.service');
  const { createPinoLoggerMock } = await import('../../../../../../../utils/logger.mock');
  type Logger = import('nestjs-pino').PinoLogger;
  type Dispatcher = import('@/server/lilka/tools/application/services/workspace-tool-dispatcher.service').WorkspaceToolDispatcher;
  let lists = 0;
  let executions = 0;
  let permitted = ['prod'];
  const registry: import('@/server/lilka/tools/domain/contracts/tool-registry.contract').ToolRegistryContract = {
    get: () => undefined,
    getAll: () => ({}),
    register: () => {},
    unregister: () => {},
    values: () => [],
  };
  const client: import('@/server/lilka/tools/domain/contracts/mcp-tool-client.contract').McpToolClientContract = {
    listTools: async (names) => {
      lists++;
      return names.includes('prod')
        ? [
            {
              name: 'prod_health',
              description: 'service health',
              parametersSchema: { type: 'object', properties: { service: { const: 'api' } }, required: ['service'] },
            },
          ]
        : [];
    },
    executeTool: async (_name, args) => {
      executions++;
      return { service: args.service, status: 'healthy' };
    },
  };
  const service = new ToolDiscoveryService(
    createPinoLoggerMock() as unknown as Logger,
    registry,
    { has: () => false, listAll: () => [] } as unknown as Dispatcher,
    client,
  );
  const runtime = createActionSurfaceRuntime({
    resolveTools: async () => ({
      find_mcp: { inputSchema: {}, execute: (args) => service.findMcp(args.query, true, permitted) },
      execute_mcp: { inputSchema: {}, execute: (args) => service.executeMcp(args.name, args.args, permitted) },
    }),
    userMessages: ['health'],
    system: 'system1',
    config: { enabledProviders: ['mcp'] },
  });
  await runtime.discover();
  expect(lists).toBe(0);
  await runtime.execute('mcp:search');
  const surface = await runtime.discover();
  const action = surface.actions.find((item) => item.label === 'prod_health')!;
  expect((await runtime.execute(action.id)).result).toEqual({ service: 'api', status: 'healthy' });
  expect(executions).toBe(1);
  expect(lists).toBeGreaterThanOrEqual(3);
  permitted = [];
  expect((await runtime.execute(action.id)).success).toBe(false);
  expect(executions).toBe(1);
});

test.each(['system1', 'system2'] as const)('MCP %s generates only unresolved fields while runtime inserts fixed service arguments', async (system) => {
  let executed: unknown;
  const tools: DomainToolSet = {
    find_mcp: {
      inputSchema: {},
      execute: () => [
        {
          name: 'prod_query',
          description: 'query api',
          parameters: { properties: { service: { enum: ['api'] }, query: { type: 'string' } }, required: ['service', 'query'] },
        },
      ],
    },
    execute_mcp: {
      inputSchema: {},
      execute: (args) => {
        executed = args;
        return 'rows';
      },
    },
  };
  const runtime = createActionSurfaceRuntime({
    resolveTools: async () => tools,
    userMessages: ['query'],
    system,
    ...(system === 'system1' ? { generationDelegate: { modelId: 'generator', generate: async () => ({ args: { query: 'status:error' } }) } } : {}),
    config: { enabledProviders: ['mcp'] },
  });
  await runtime.discover();
  await runtime.execute('mcp:search');
  const surface = await runtime.discover();
  const action = surface.actions.find((item) => item.label.endsWith('prod_query'))!;
  expect(action.generatedFields.args!.properties).toEqual({ query: { type: 'string' } });
  expect(action.generatedFields.args!.required).toEqual(['query']);
  const fields = system === 'system1' ? await runtime.generateSelectedFields(action.id, surface.version) : { args: { query: 'status:error' } };
  expect((await runtime.execute(action.id, fields, surface.version)).success).toBe(true);
  expect(executed).toEqual({ name: 'prod_query', args: { service: 'api', query: 'status:error' } });
});

test('filesystem materializes a named directory listing after navigation without generating a path', async () => {
  const root = await mkdtemp(join(tmpdir(), 'surface-list-'));
  let listed: unknown;
  try {
    await mkdir(join(root, 'src'));
    const runtime = createActionSurfaceRuntime({
      system: 'system1',
      workspaceRoot: root,
      userMessages: ['List folder src'],
      config: { enabledProviders: ['filesystem'] },
      resolveTools: async () => ({
        dir_list: {
          inputSchema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
          execute: (args) => {
            listed = args.path;
            return ['main.ts'];
          },
        },
      }),
    });
    const rootSurface = await runtime.discover();
    await runtime.execute(rootSurface.actions.find((action) => action.label === 'enter:src')!.id, {}, rootSurface.version);
    const surface = await runtime.discover();
    const action = surface.actions.find((item) => item.label === 'list:src')!;
    expect(action.generatedFields).toEqual({});
    expect((await runtime.execute(action.id, {}, surface.version)).result).toEqual(['main.ts']);
    expect(listed).toBe(join(await realpath(root), 'src'));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('MCP invalidation requires rediscovery before a removed capability can return', async () => {
  let connected = true;
  let effects = 0;
  const runtime = createActionSurfaceRuntime({
    system: 'system1',
    config: { enabledProviders: ['mcp'] },
    userMessages: ['Health'],
    resolveTools: async () => ({
      find_mcp: { inputSchema: {}, execute: () => (connected ? [{ name: 'prod_health', parameters: { type: 'object', properties: {} } }] : []) },
      execute_mcp: {
        inputSchema: {},
        execute: () => {
          effects++;
          return 'healthy';
        },
      },
    }),
  });
  await runtime.discover();
  await runtime.execute('mcp:search');
  const surface = await runtime.discover();
  const action = surface.actions.find((item) => item.label === 'prod_health')!;
  connected = false;
  expect((await runtime.execute(action.id)).error).toBe('ACTION_MCP_REMOVED');
  expect(effects).toBe(0);
  const retry = await runtime.discover();
  expect(retry.actions.map((item) => item.id)).toEqual(['mcp:search']);
  connected = true;
  await runtime.execute('mcp:search', {}, retry.version);
  const refreshed = await runtime.discover();
  expect((await runtime.execute(refreshed.actions.find((item) => item.label === 'prod_health')!.id, {}, refreshed.version)).result).toBe('healthy');
  expect(effects).toBe(1);
});
