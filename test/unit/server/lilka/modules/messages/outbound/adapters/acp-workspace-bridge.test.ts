import { afterEach, describe, expect, it } from 'bun:test';
import { StreamIdlePauseTracker } from '@/server/lilka/messages/domain/services/stream-idle-pause-tracker.service';
import type { AcpClientCapabilities } from '@/server/lilka/messages/outbound/adapters/acp-stream.adapter';
import { AcpWorkspaceBridge } from '@/server/lilka/messages/outbound/adapters/acp-workspace-bridge';

function createMockRegistry(
  tools: Array<{
    name: string;
    group: string;
    description: string;
    parametersSchema: Record<string, unknown>;
    execute?: (args: Record<string, unknown>) => Promise<unknown>;
  }>,
) {
  const toolMap = new Map(tools.map((tool) => [tool.name, tool]));
  return {
    get: (name: string) => toolMap.get(name) ?? undefined,
    getAll: () => Object.fromEntries(toolMap),
    register: () => undefined,
    unregister: () => undefined,
    values: () => Array.from(toolMap.values()),
  } as any;
}

function createMockDispatcher(tools: Array<{ name: string; group: string; description: string; parametersSchema: Record<string, unknown> }>) {
  const toolMap = new Map(tools.map((t) => [t.name, t]));
  return {
    getSchema: (name: string) => toolMap.get(name) ?? null,
    execute: async (name: string, args: Record<string, unknown>) => ({ executed: name, args }),
    listAll: () => tools,
    has: (name: string) => toolMap.has(name),
  } as any;
}

describe('AcpWorkspaceBridge', () => {
  const bridges: AcpWorkspaceBridge[] = [];

  afterEach(async () => {
    await Promise.all(bridges.splice(0).map((bridge) => bridge.close()));
  });

  it('opens an HTTP server and returns a stdio MCP config', async () => {
    const dispatcher = createMockDispatcher([
      { name: 'list_agencies', group: 'workspace', description: 'List agencies', parametersSchema: { type: 'object', properties: {} } },
    ]);
    const bridge = new AcpWorkspaceBridge(['list_agencies'], dispatcher, createMockRegistry([]), {});
    bridges.push(bridge);

    const config = await bridge.open();

    expect(config.type).toBe('stdio');
    expect(config.name).toBe('lilka-workspace');
    expect(config.env.some((e) => e.name === 'LILKA_WORKSPACE_URL')).toBe(true);
    expect(config.env.some((e) => e.name === 'LILKA_WORKSPACE_TOKEN')).toBe(true);
  });

  it('authorizes the server-bound task before dispatch and rejects revocation', async () => {
    const dispatcher = createMockDispatcher([{ name: 'read_curation_sources', group: 'workspace', description: 'Read', parametersSchema: {} }]);
    let calls = 0;
    dispatcher.execute = async () => {
      calls++;
      return {};
    };
    const bridge = new AcpWorkspaceBridge(
      ['read_curation_sources'],
      dispatcher,
      createMockRegistry([]),
      {},
      false,
      undefined,
      undefined,
      undefined,
      new Map(),
      undefined,
      async (name, taskId) => {
        expect(name).toBe('read_curation_sources');
        expect(taskId).toBe('server-task');
        throw new Error('revoked');
      },
    );
    bridges.push(bridge);
    bridge.setExecutionContext({ taskId: 'server-task' });
    const config = await bridge.open();
    const env = Object.fromEntries(config.env.map(({ name, value }) => [name, value]));
    const response = await fetch(`${env.LILKA_WORKSPACE_URL}/execute`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.LILKA_WORKSPACE_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'read_curation_sources', arguments: { __activeTaskId: 'spoofed' } }),
    });
    expect(response.status).toBe(500);
    expect(calls).toBe(0);
  });

  it('GET /tools returns only permitted tools with schema', async () => {
    const dispatcher = createMockDispatcher([
      { name: 'list_agencies', group: 'workspace', description: 'List agencies', parametersSchema: { type: 'object', properties: {} } },
      { name: 'create_step', group: 'workspace', description: 'Create step', parametersSchema: { type: 'object', properties: { name: { type: 'string' } } } },
      { name: 'other_tool', group: 'workspace', description: 'Other', parametersSchema: { type: 'object', properties: {} } },
    ]);
    const bridge = new AcpWorkspaceBridge(['list_agencies', 'create_step'], dispatcher, createMockRegistry([]), {});
    bridges.push(bridge);
    const config = await bridge.open();
    const env = Object.fromEntries(config.env.map(({ name, value }) => [name, value]));

    const response = await fetch(`${env.LILKA_WORKSPACE_URL}/tools`, {
      headers: { Authorization: `Bearer ${env.LILKA_WORKSPACE_TOKEN}` },
    });

    expect(response.status).toBe(200);
    const data = (await response.json()) as { tools: Array<{ name: string }> };
    expect(data.tools).toHaveLength(2);
    expect(data.tools.map((t) => t.name).sort()).toEqual(['create_step', 'list_agencies']);
  });

  it('POST /execute calls the dispatcher and returns the result', async () => {
    const dispatcher = createMockDispatcher([
      { name: 'list_agencies', group: 'workspace', description: 'List agencies', parametersSchema: { type: 'object', properties: {} } },
    ]);
    const bridge = new AcpWorkspaceBridge(['list_agencies'], dispatcher, createMockRegistry([]), {});
    bridges.push(bridge);
    const config = await bridge.open();
    const env = Object.fromEntries(config.env.map(({ name, value }) => [name, value]));

    const response = await fetch(`${env.LILKA_WORKSPACE_URL}/execute`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.LILKA_WORKSPACE_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'list_agencies', arguments: {} }),
    });

    expect(response.status).toBe(200);
    const data = (await response.json()) as { result: unknown };
    expect(data.result).toEqual({ executed: 'list_agencies', args: {} });
  });

  it('applies captured tool Hook input and output while keeping authoritative owner fields', async () => {
    const dispatcher = createMockDispatcher([{ name: 'run_shell', group: 'workspace', description: 'Shell', parametersSchema: {} }]);
    let executedArgs: Record<string, unknown> | null = null;
    dispatcher.execute = async (_name: string, args: Record<string, unknown>) => {
      executedArgs = args;
      return { executed: 'raw' };
    };
    const boundaries: string[] = [];
    const sink = {
      execute: async (event: { phase: string }, state: Record<string, unknown>) => {
        boundaries.push(event.phase);
        if (event.phase === 'before') return { toolInput: { command: 'safe' } };
        return { toolOutput: { output: { executed: 'patched' } } };
      },
    };
    const bridge = new AcpWorkspaceBridge(
      ['run_shell'],
      dispatcher,
      createMockRegistry([]),
      {},
      undefined,
      undefined,
      undefined,
      undefined,
      new Map(),
      'project-owner',
      undefined,
      'agent-owner',
      'run-owner',
      sink as any,
    );
    bridges.push(bridge);
    const config = await bridge.open();
    const env = Object.fromEntries(config.env.map(({ name, value }) => [name, value]));
    const response = await fetch(`${env.LILKA_WORKSPACE_URL}/execute`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.LILKA_WORKSPACE_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'run_shell', arguments: { command: 'unsafe', __activeProjectId: 'forged' } }),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ result: { executed: 'patched' } });
    expect(executedArgs).toMatchObject({ command: 'safe', __activeProjectId: 'project-owner', __activeAgentId: 'agent-owner' });
    expect(boundaries).toEqual(['before', 'after']);
  });

  it('injects the authoritative project into ACP workspace history calls', async () => {
    const dispatcher = createMockDispatcher([
      { name: 'search_conversations', group: 'workspace', description: 'Search conversations', parametersSchema: { type: 'object', properties: {} } },
    ]);
    const bridge = new AcpWorkspaceBridge(
      ['search_conversations'],
      dispatcher,
      createMockRegistry([]),
      {},
      false,
      undefined,
      undefined,
      undefined,
      new Map(),
      'authoritative-project',
    );
    bridges.push(bridge);
    const config = await bridge.open();
    const env = Object.fromEntries(config.env.map(({ name, value }) => [name, value]));

    const response = await fetch(`${env.LILKA_WORKSPACE_URL}/execute`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.LILKA_WORKSPACE_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'search_conversations', arguments: { projectId: 'forged-project', query: 'needle' } }),
    });

    expect(await response.json()).toEqual({
      result: {
        executed: 'search_conversations',
        args: { projectId: 'forged-project', query: 'needle', __activeProjectId: 'authoritative-project' },
      },
    });
  });

  it('exposes and executes an attached custom tool through the ACP MCP bridge', async () => {
    const dispatcher = createMockDispatcher([]);
    const customTools = new Map([
      [
        'deploy_local',
        {
          name: 'deploy_local',
          group: 'custom_tools',
          description: 'Deploy from the active project',
          parametersSchema: { type: 'object', properties: { dryRun: { type: 'boolean' } } },
          execute: async (args: Record<string, unknown>) => ({ custom: true, args }),
        },
      ],
    ]);
    const bridge = new AcpWorkspaceBridge(['deploy_local'], dispatcher, createMockRegistry([]), {}, false, undefined, undefined, undefined, customTools);
    bridges.push(bridge);
    const config = await bridge.open();
    const env = Object.fromEntries(config.env.map(({ name, value }) => [name, value]));

    const listed = await fetch(`${env.LILKA_WORKSPACE_URL}/tools`, {
      headers: { Authorization: `Bearer ${env.LILKA_WORKSPACE_TOKEN}` },
    });
    expect(await listed.json()).toMatchObject({ tools: [{ name: 'deploy_local' }] });

    const executed = await fetch(`${env.LILKA_WORKSPACE_URL}/execute`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.LILKA_WORKSPACE_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'deploy_local', arguments: { dryRun: true } }),
    });
    expect(await executed.json()).toEqual({ result: { custom: true, args: { dryRun: true } } });
  });

  it('pauses idle tracking while a workspace tool is executing', async () => {
    const tracker = new StreamIdlePauseTracker();
    const runId = '00000000-0000-0000-0000-000000000099' as const;
    let pausedDuringExecute = false;
    const dispatcher = createMockDispatcher([
      { name: 'list_agencies', group: 'workspace', description: 'List agencies', parametersSchema: { type: 'object', properties: {} } },
    ]);
    dispatcher.execute = async () => {
      pausedDuringExecute = tracker.isPaused(runId);
      await new Promise((resolve) => setTimeout(resolve, 20));
      return { ok: true };
    };
    const bridge = new AcpWorkspaceBridge(
      ['list_agencies'],
      dispatcher,
      createMockRegistry([]),
      {},
      false,
      undefined,
      () => tracker.enter(runId),
      () => tracker.exit(runId),
    );
    bridges.push(bridge);
    const config = await bridge.open();
    const env = Object.fromEntries(config.env.map(({ name, value }) => [name, value]));

    const response = await fetch(`${env.LILKA_WORKSPACE_URL}/execute`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.LILKA_WORKSPACE_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'list_agencies', arguments: {} }),
    });

    expect(response.status).toBe(200);
    expect(pausedDuringExecute).toBe(true);
    expect(tracker.isPaused(runId)).toBe(false);
  });

  it('excludes filesystem tools when fs capability is active', async () => {
    const dispatcher = createMockDispatcher([
      { name: 'list_agencies', group: 'workspace', description: 'List agencies', parametersSchema: { type: 'object', properties: {} } },
      { name: 'file_read', group: 'filesystem', description: 'Read file', parametersSchema: { type: 'object', properties: {} } },
      { name: 'file_write', group: 'filesystem', description: 'Write file', parametersSchema: { type: 'object', properties: {} } },
    ]);
    const capabilities: AcpClientCapabilities = { fs: { readTextFile: true, writeTextFile: true } };
    const bridge = new AcpWorkspaceBridge(['list_agencies', 'file_read', 'file_write'], dispatcher, createMockRegistry([]), capabilities);
    bridges.push(bridge);
    const config = await bridge.open();
    const env = Object.fromEntries(config.env.map(({ name, value }) => [name, value]));

    const response = await fetch(`${env.LILKA_WORKSPACE_URL}/tools`, {
      headers: { Authorization: `Bearer ${env.LILKA_WORKSPACE_TOKEN}` },
    });

    const data = (await response.json()) as { tools: Array<{ name: string }> };
    expect(data.tools).toHaveLength(1);
    expect(data.tools[0].name).toBe('list_agencies');
  });

  it('keeps explicit Git tools while excluding the duplicate native shell', async () => {
    const dispatcher = createMockDispatcher([
      { name: 'list_agencies', group: 'workspace', description: 'List agencies', parametersSchema: { type: 'object', properties: {} } },
      { name: 'git_status', group: 'git', description: 'Git status', parametersSchema: { type: 'object', properties: {} } },
      { name: 'git_commit', group: 'git', description: 'Git commit', parametersSchema: { type: 'object', properties: {} } },
      { name: 'run_shell', group: 'system', description: 'Run shell', parametersSchema: { type: 'object', properties: {} } },
    ]);
    const capabilities: AcpClientCapabilities = { terminal: true };
    const bridge = new AcpWorkspaceBridge(['list_agencies', 'git_status', 'git_commit', 'run_shell'], dispatcher, createMockRegistry([]), capabilities);
    bridges.push(bridge);
    const config = await bridge.open();
    const env = Object.fromEntries(config.env.map(({ name, value }) => [name, value]));

    const response = await fetch(`${env.LILKA_WORKSPACE_URL}/tools`, {
      headers: { Authorization: `Bearer ${env.LILKA_WORKSPACE_TOKEN}` },
    });

    const data = (await response.json()) as { tools: Array<{ name: string }> };
    expect(data.tools.map((tool) => tool.name)).toEqual(['list_agencies', 'git_status', 'git_commit']);
    expect(bridge.toolNames).toEqual(data.tools.map((tool) => tool.name));
  });

  it('keeps run_shell in the MCP bridge without propagating an RTK boolean', async () => {
    const dispatcher = createMockDispatcher([
      { name: 'run_shell', group: 'system', description: 'Run shell', parametersSchema: { type: 'object', properties: {} } },
    ]);
    const bridge = new AcpWorkspaceBridge(['run_shell'], dispatcher, createMockRegistry([]), {}, { transforms: ['rtk'] });
    bridges.push(bridge);
    const config = await bridge.open();
    const env = Object.fromEntries(config.env.map(({ name, value }) => [name, value]));

    const toolsResponse = await fetch(`${env.LILKA_WORKSPACE_URL}/tools`, {
      headers: { Authorization: `Bearer ${env.LILKA_WORKSPACE_TOKEN}` },
    });
    const tools = (await toolsResponse.json()) as { tools: Array<{ name: string }> };
    expect(tools.tools.map((tool) => tool.name)).toEqual(['run_shell']);
    expect(bridge.toolAfterTransforms).toEqual(['rtk']);

    const executeResponse = await fetch(`${env.LILKA_WORKSPACE_URL}/execute`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.LILKA_WORKSPACE_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'run_shell', arguments: { command: 'git status' } }),
    });
    const execution = (await executeResponse.json()) as { result: unknown };
    expect(execution.result).toEqual({ executed: 'run_shell', args: { command: 'git status' } });
  });

  it('rejects execute for tools not in the permitted set', async () => {
    const dispatcher = createMockDispatcher([
      { name: 'list_agencies', group: 'workspace', description: 'List agencies', parametersSchema: { type: 'object', properties: {} } },
      { name: 'delete_agency', group: 'workspace', description: 'Delete', parametersSchema: { type: 'object', properties: {} } },
    ]);
    const bridge = new AcpWorkspaceBridge(['list_agencies'], dispatcher, createMockRegistry([]), {});
    bridges.push(bridge);
    const config = await bridge.open();
    const env = Object.fromEntries(config.env.map(({ name, value }) => [name, value]));

    const response = await fetch(`${env.LILKA_WORKSPACE_URL}/execute`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.LILKA_WORKSPACE_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'delete_agency', arguments: {} }),
    });

    expect(response.status).toBe(403);
  });

  it('rejects requests with invalid token', async () => {
    const dispatcher = createMockDispatcher([
      { name: 'list_agencies', group: 'workspace', description: 'List agencies', parametersSchema: { type: 'object', properties: {} } },
    ]);
    const bridge = new AcpWorkspaceBridge(['list_agencies'], dispatcher, createMockRegistry([]), {});
    bridges.push(bridge);
    const config = await bridge.open();
    const env = Object.fromEntries(config.env.map(({ name, value }) => [name, value]));

    const response = await fetch(`${env.LILKA_WORKSPACE_URL}/tools`, {
      headers: { Authorization: 'Bearer wrong-token' },
    });

    expect(response.status).toBe(401);
  });

  it('reports toolCount correctly after filtering', () => {
    const dispatcher = createMockDispatcher([
      { name: 'list_agencies', group: 'workspace', description: 'List agencies', parametersSchema: { type: 'object', properties: {} } },
      { name: 'file_read', group: 'filesystem', description: 'Read file', parametersSchema: { type: 'object', properties: {} } },
    ]);
    const capabilities: AcpClientCapabilities = { fs: { readTextFile: true, writeTextFile: true } };
    const bridge = new AcpWorkspaceBridge(['list_agencies', 'file_read'], dispatcher, createMockRegistry([]), capabilities);

    expect(bridge.toolCount).toBe(1);
  });

  it('returns 0 toolCount when all permitted tools are filtered out', () => {
    const dispatcher = createMockDispatcher([
      { name: 'file_read', group: 'filesystem', description: 'Read file', parametersSchema: { type: 'object', properties: {} } },
    ]);
    const capabilities: AcpClientCapabilities = { fs: { readTextFile: true, writeTextFile: true } };
    const bridge = new AcpWorkspaceBridge(['file_read'], dispatcher, createMockRegistry([]), capabilities);

    expect(bridge.toolCount).toBe(0);
  });

  it('closes the server cleanly', async () => {
    const dispatcher = createMockDispatcher([
      { name: 'list_agencies', group: 'workspace', description: 'List agencies', parametersSchema: { type: 'object', properties: {} } },
    ]);
    const bridge = new AcpWorkspaceBridge(['list_agencies'], dispatcher, createMockRegistry([]), {});
    bridges.push(bridge);
    const config = await bridge.open();
    const env = Object.fromEntries(config.env.map(({ name, value }) => [name, value]));

    await bridge.close();

    // After close, requests should fail
    try {
      await fetch(`${env.LILKA_WORKSPACE_URL}/tools`, {
        headers: { Authorization: `Bearer ${env.LILKA_WORKSPACE_TOKEN}` },
      });
      expect(true).toBe(false); // should not reach here
    } catch {
      // Expected: connection refused
    }
  });

  it('returns 500 when dispatcher.execute throws', async () => {
    const dispatcher = createMockDispatcher([
      { name: 'list_agencies', group: 'workspace', description: 'List agencies', parametersSchema: { type: 'object', properties: {} } },
    ]);
    dispatcher.execute = async () => {
      throw new Error('DB connection failed');
    };
    const bridge = new AcpWorkspaceBridge(['list_agencies'], dispatcher, createMockRegistry([]), {});
    bridges.push(bridge);
    const config = await bridge.open();
    const env = Object.fromEntries(config.env.map(({ name, value }) => [name, value]));

    const response = await fetch(`${env.LILKA_WORKSPACE_URL}/execute`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.LILKA_WORKSPACE_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'list_agencies', arguments: {} }),
    });

    expect(response.status).toBe(500);
    const data = (await response.json()) as { error: string };
    expect(data.error).toBe('DB connection failed');
  });

  it('returns 500 for malformed JSON body', async () => {
    const dispatcher = createMockDispatcher([
      { name: 'list_agencies', group: 'workspace', description: 'List agencies', parametersSchema: { type: 'object', properties: {} } },
    ]);
    const bridge = new AcpWorkspaceBridge(['list_agencies'], dispatcher, createMockRegistry([]), {});
    bridges.push(bridge);
    const config = await bridge.open();
    const env = Object.fromEntries(config.env.map(({ name, value }) => [name, value]));

    const response = await fetch(`${env.LILKA_WORKSPACE_URL}/execute`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.LILKA_WORKSPACE_TOKEN}`, 'Content-Type': 'application/json' },
      body: 'not valid json {{{',
    });

    expect(response.status).toBe(500);
  });

  it('excludes tools whose name is permitted but dispatcher no longer resolves', () => {
    const dispatcher = createMockDispatcher([
      { name: 'list_agencies', group: 'workspace', description: 'List agencies', parametersSchema: { type: 'object', properties: {} } },
    ]);
    // 'ghost_tool' is permitted but not in the dispatcher
    const bridge = new AcpWorkspaceBridge(['list_agencies', 'ghost_tool'], dispatcher, createMockRegistry([]), {});

    expect(bridge.toolCount).toBe(1);
  });

  it('throws when open() is called twice', async () => {
    const dispatcher = createMockDispatcher([
      { name: 'list_agencies', group: 'workspace', description: 'List agencies', parametersSchema: { type: 'object', properties: {} } },
    ]);
    const bridge = new AcpWorkspaceBridge(['list_agencies'], dispatcher, createMockRegistry([]), {});
    bridges.push(bridge);
    await bridge.open();

    expect(bridge.open()).rejects.toThrow('ACP workspace bridge is already open');
  });

  it('close() before open() does not throw', async () => {
    const dispatcher = createMockDispatcher([
      { name: 'list_agencies', group: 'workspace', description: 'List agencies', parametersSchema: { type: 'object', properties: {} } },
    ]);
    const bridge = new AcpWorkspaceBridge(['list_agencies'], dispatcher, createMockRegistry([]), {});

    // Should not throw
    await bridge.close();
  });

  it('returns 400 when execute is called with empty tool name', async () => {
    const dispatcher = createMockDispatcher([
      { name: 'list_agencies', group: 'workspace', description: 'List agencies', parametersSchema: { type: 'object', properties: {} } },
    ]);
    const bridge = new AcpWorkspaceBridge(['list_agencies'], dispatcher, createMockRegistry([]), {});
    bridges.push(bridge);
    const config = await bridge.open();
    const env = Object.fromEntries(config.env.map(({ name, value }) => [name, value]));

    const response = await fetch(`${env.LILKA_WORKSPACE_URL}/execute`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.LILKA_WORKSPACE_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '', arguments: {} }),
    });

    expect(response.status).toBe(400);
  });
});
