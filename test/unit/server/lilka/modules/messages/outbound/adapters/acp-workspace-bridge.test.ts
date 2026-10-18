import { afterEach, describe, expect, it } from 'bun:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { AcpWorkspaceBridge } from '@/server/lilka/messages/outbound/adapters/acp-workspace-bridge';
import { WorkspaceToolDispatcher } from '@/server/lilka/tools/application/services/workspace-tool-dispatcher.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const bridges: AcpWorkspaceBridge[] = [];
afterEach(async () => {
  await Promise.all(bridges.splice(0).map((bridge) => bridge.close()));
});
const create = async (
  schema: Record<string, unknown> = { type: 'object', properties: {} },
  effect: (args: Record<string, unknown>) => Promise<unknown> = async () => 'ok',
  authorize?: () => Promise<void>,
  onStart?: (runId?: string) => void,
  hookSink?: any,
) => {
  const definition = { name: 'status', group: 'workspace', description: 'Service status', parametersSchema: schema };
  const registry = { get: () => definition, values: () => [{ ...definition, execute: effect }] } as any;
  const bridge = new AcpWorkspaceBridge(
    ['status'],
    new WorkspaceToolDispatcher(createPinoLoggerMock() as any, registry),
    registry,
    {},
    undefined,
    undefined,
    onStart,
    undefined,
    new Map(),
    'project-1',
    authorize,
    'agent-1',
    'run-1',
    hookSink,
  );
  bridges.push(bridge);
  const config = await bridge.open();
  const env = Object.fromEntries(config.env.map((item) => [item.name, item.value]));
  const call = async (name: string, args: Record<string, unknown>) => {
    const response = await fetch(`${env.LILKA_WORKSPACE_URL}/execute`, {
      method: 'POST',
      headers: { authorization: `Bearer ${env.LILKA_WORKSPACE_TOKEN}`, 'content-type': 'application/json' },
      body: JSON.stringify({ name, arguments: args }),
    });
    return { status: response.status, body: (await response.json()) as any };
  };
  const tools = async () => {
    const response = await fetch(`${env.LILKA_WORKSPACE_URL}/tools`, { headers: { authorization: `Bearer ${env.LILKA_WORKSPACE_TOKEN}` } });
    return ((await response.json()) as any).tools;
  };
  return { bridge, config, env, call, tools };
};
describe('ACP workspace direct tools', () => {
  it('rebinds tool execution and idle tracking to each generation of a warm session', async () => {
    const started: Array<string | undefined> = [];
    const executed: unknown[] = [];
    const fixture = await create(
      undefined,
      async (args) => {
        executed.push(args.__generationRunId);
        return 'ok';
      },
      undefined,
      (runId) => started.push(runId),
    );
    fixture.bridge.setExecutionContext({ generationRunId: 'first-generation' });
    expect((await fixture.call('status', {})).status).toBe(200);
    fixture.bridge.setExecutionContext({ generationRunId: 'second-generation' });
    expect((await fixture.call('status', {})).status).toBe(200);
    expect(executed).toEqual(['first-generation', 'second-generation']);
    expect(started).toEqual(['first-generation', 'second-generation']);
  });
  it('discovers and executes a tool through the actual MCP stdio subprocess', async () => {
    const fixture = await create(
      { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false },
      async (args) => ({ received: args.text, project: args.__activeProjectId }),
    );
    const client = new Client({ name: 'acp-regression', version: '1' });
    const transport = new StdioClientTransport({ command: fixture.config.command, args: fixture.config.args, env: fixture.env, stderr: 'pipe' });
    try {
      await client.connect(transport);
      expect((await client.listTools()).tools.map((tool) => tool.name)).toEqual(['status']);
      const result = await client.callTool({ name: 'status', arguments: { text: 'first tokens preserved' } });
      expect(result.content).toEqual([{ type: 'text', text: JSON.stringify({ received: 'first tokens preserved', project: 'project-1' }, null, 2) }]);
      await expect(client.callTool({ name: 'status', arguments: { text: 3 } })).rejects.toThrow('Invalid tool arguments');
      expect((await client.listTools()).tools).toHaveLength(1);
    } finally {
      await client.close();
      await transport.close();
    }
  });
  it('lists actual named tools and rejects unauthenticated discovery', async () => {
    const fixture = await create();
    expect((await fixture.tools()).map((tool: any) => tool.name)).toEqual(['status']);
    expect((await fetch(`${fixture.env.LILKA_WORKSPACE_URL}/tools`)).status).toBe(401);
  });
  it('executes the named tool and binds authoritative project context', async () => {
    let args: any;
    const fixture = await create(undefined, async (input) => {
      args = input;
      return 'healthy';
    });
    expect((await fixture.call('status', { __activeProjectId: 'foreign' })).status).toBe(400);
    expect(args).toBeUndefined();
    const result = await fixture.call('status', {});
    expect(result.status).toBe(200);
    expect(result.body.result).toBe('healthy');
    expect(args.__activeProjectId).toBe('project-1');
  });
  it('rejects forged principal and binds legitimate calls to the originating server run context', async () => {
    let args: any;
    const fixture = await create(undefined, async (input) => {
      args = input;
      return 'ok';
    });
    fixture.bridge.setExecutionContext({ memoryPrincipal: 'account-A', taskId: 'task-A' });
    expect((await fixture.call('status', { __activeMemoryPrincipal: 'account-B', __activeTaskId: 'task-B' })).status).toBe(400);
    expect(args).toBeUndefined();
    expect((await fixture.call('status', {})).status).toBe(200);
    expect(args.__activeMemoryPrincipal).toBe('account-A');
    expect(args.__activeTaskId).toBe('task-A');
    fixture.bridge.setExecutionContext({ memoryPrincipal: 'account-B' });
    expect((await fixture.call('status', { __activeMemoryPrincipal: 'account-A' })).status).toBe(400);
    await fixture.call('status', {});
    expect(args.__activeMemoryPrincipal).toBe('account-B');
  });
  it('rejects tools outside the permission inventory', async () => {
    let effects = 0;
    const fixture = await create(undefined, async () => effects++);
    expect((await fixture.call('invented', {})).status).toBe(400);
    expect((await fixture.call('choice', { choice: 'tools:search' })).status).toBe(400);
    expect(effects).toBe(0);
  });
  it('validates direct tool arguments before executing', async () => {
    let effects = 0;
    const fixture = await create(
      { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false },
      async () => effects++,
    );
    expect((await fixture.call('status', { text: 3 })).status).toBe(400);
    expect(effects).toBe(0);
    expect((await fixture.call('status', { text: 'valid' })).status).toBe(200);
    expect(effects).toBe(1);
  });
  it('rechecks authorization before the effect', async () => {
    let effects = 0;
    const fixture = await create(
      undefined,
      async () => effects++,
      async () => {
        throw new Error('Permission revoked');
      },
    );
    const result = await fixture.call('status', {});
    expect(result.status).toBe(400);
    expect(result.body.error).toContain('Permission revoked');
    expect(effects).toBe(0);
  });
});

describe('ACP effective tool outcome', () => {
  it('preserves an explicit execution failure and emits the error hook once', async () => {
    const phases: string[] = [];
    const fixture = await create(undefined, async () => ({ success: false, code: 'SCRIPT_EXIT_FAILED', error: 'exit 7' }), undefined, undefined, {
      execute: async (event: any, state: any) => { phases.push(event.phase); return state; },
    });
    const response = await fixture.call('status', {});
    expect(response.status).toBe(200);
    expect(response.body.result).toEqual({ success: false, code: 'SCRIPT_EXIT_FAILED', error: 'exit 7' });
    expect(phases).toEqual(['before', 'error']);
  });
  it('preserves successful data and does not classify a domain negative as failure', async () => {
    const phases: string[] = [];
    const fixture = await create(undefined, async () => ({ success: false, found: false }), undefined, undefined, {
      execute: async (event: any, state: any) => { phases.push(event.phase); return state; },
    });
    expect((await fixture.call('status', {})).body.result).toEqual({ success: false, found: false });
    expect(phases).toEqual(['before', 'after']);
  });
});
