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
  toolName = 'status',
  onToolResult?: (toolName: string, args: Record<string, unknown>, result: unknown) => void,
) => {
  const definition = { name: toolName, group: 'workspace', description: 'Service status', parametersSchema: schema };
  const registry = { get: () => definition, values: () => [{ ...definition, execute: effect }] } as any;
  const bridge = new AcpWorkspaceBridge(
    [toolName],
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
    undefined,
    { onToolResult },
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
  for (const provider of ['Cursor', 'Kiro']) {
    it(`preserves ${provider} chat delivery metadata over the real MCP stdio boundary`, async () => {
      const conversationMessage = {
        sourceConversationId: `${provider}-origin`,
        sourceConversationTitle: `${provider} chat`,
        targetConversationId: 'child-1',
        targetConversationTitle: 'Child',
        message: 'Hello child',
      };
      let captured: any;
      const fixture = await create(
        { type: 'object', properties: { conversationId: { type: 'string' }, message: { type: 'string' } }, required: ['conversationId', 'message'] },
        async (args) => {
          captured = args;
          return { success: true, conversationMessage };
        },
        undefined,
        undefined,
        undefined,
        'send_message_to_conversation',
      );
      fixture.bridge.setExecutionContext({ conversationId: conversationMessage.sourceConversationId });
      const client = new Client({ name: provider.toLowerCase(), version: 'fixture' });
      const transport = new StdioClientTransport({ command: fixture.config.command, args: fixture.config.args, env: fixture.env, stderr: 'pipe' });
      try {
        await client.connect(transport);
        const response = await client.callTool({ name: 'send_message_to_conversation', arguments: { conversationId: 'child-1', message: 'Hello child' } });
        expect(captured.__activeConversationId).toBe(conversationMessage.sourceConversationId);
        expect(JSON.parse((response.content as any)[0].text)).toEqual({ success: true, conversationMessage });
      } finally {
        await client.close();
        await transport.close();
      }
    });
  }
  it('publishes the actual workspace result to the server observer before ACP can replace it', async () => {
    const receipt = {
      conversationMessage: {
        sourceConversationId: 'origin',
        sourceConversationTitle: 'Origin',
        targetConversationId: 'target',
        targetConversationTitle: 'Target',
        message: 'Hello',
      },
    };
    const seen: unknown[] = [];
    const fixture = await create(
      undefined,
      async () => receipt,
      undefined,
      undefined,
      undefined,
      'execute_tool',
      (name, args, result) => seen.push({ name, args, result }),
    );
    const args = { name: 'send_message_to_conversation', args: { conversationId: 'target', message: 'Hello' } };
    expect((await fixture.call('execute_tool', args)).status).toBe(200);
    expect(seen).toEqual([{ name: 'execute_tool', args, result: receipt }]);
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
      execute: async (event: any, state: any) => {
        phases.push(event.phase);
        return state;
      },
    });
    const response = await fixture.call('status', {});
    expect(response.status).toBe(200);
    expect(response.body.result).toEqual({ success: false, code: 'SCRIPT_EXIT_FAILED', error: 'exit 7' });
    expect(phases).toEqual(['before', 'error']);
  });
  it('preserves successful data and does not classify a domain negative as failure', async () => {
    const phases: string[] = [];
    const fixture = await create(undefined, async () => ({ success: false, found: false }), undefined, undefined, {
      execute: async (event: any, state: any) => {
        phases.push(event.phase);
        return state;
      },
    });
    expect((await fixture.call('status', {})).body.result).toEqual({ success: false, found: false });
    expect(phases).toEqual(['before', 'after']);
  });

  it('unwraps live execute_tools single-tool calls and preserves execute_tools code_mode payloads', async () => {
    const hookEvents: Array<{ phase: string; toolName: string; toolInput: unknown }> = [];
    const liveInputs: unknown[] = [];
    const registry = { get: () => null, values: () => [] } as any;
    const bridge = new AcpWorkspaceBridge(
      [],
      new WorkspaceToolDispatcher(createPinoLoggerMock() as any, registry),
      registry,
      {},
      undefined,
      undefined,
      undefined,
      undefined,
      new Map(),
      'project-1',
      undefined,
      'agent-1',
      'run-1',
      {
        execute: async (event: any, state: any) => {
          hookEvents.push({ phase: event.phase, toolName: event.toolName, toolInput: state.toolInput });
          if (event.phase === 'before' && event.toolName === 'file_read') {
            return { ...state, toolInput: { ...state.toolInput, patched: true } };
          }
          return state;
        },
      } as any,
      undefined,
      {
        resolveTools: async () =>
          ({
            execute_tools: {
              description: 'Run tools',
              inputSchema: { type: 'object', properties: {} },
              execute: async (args: unknown) => {
                liveInputs.push(args);
                return { ok: true };
              },
            },
          }) as any,
      },
    );
    bridges.push(bridge);
    const config = await bridge.open();
    const env = Object.fromEntries(config.env.map((item) => [item.name, item.value]));
    const call = async (args: Record<string, unknown>) =>
      fetch(`${env.LILKA_WORKSPACE_URL}/execute`, {
        method: 'POST',
        headers: { authorization: `Bearer ${env.LILKA_WORKSPACE_TOKEN}`, 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'execute_tools', arguments: args }),
      });

    expect((await call({ name: 'file_read', args: { path: 'a.ts' } })).status).toBe(200);
    expect((await call({ code_mode: true, code: 'return 1;' })).status).toBe(200);
    expect(liveInputs).toEqual([
      { name: 'file_read', args: { path: 'a.ts', patched: true } },
      { code_mode: true, code: 'return 1;' },
    ]);
    expect(hookEvents.map((e) => [e.phase, e.toolName])).toEqual([
      ['before', 'file_read'],
      ['after', 'file_read'],
      ['before', 'execute_tools'],
      ['after', 'execute_tools'],
    ]);
  });
});
