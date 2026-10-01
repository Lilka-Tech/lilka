import { afterEach, describe, expect, it } from 'bun:test';
import { AcpWorkspaceBridge } from '@/server/lilka/messages/outbound/adapters/acp-workspace-bridge';

const bridges: AcpWorkspaceBridge[] = [];
afterEach(async () => {
  await Promise.all(bridges.splice(0).map((bridge) => bridge.close()));
});
const create = async (
  schema: Record<string, unknown> = { type: 'object', properties: {} },
  effect: (args: Record<string, unknown>) => Promise<unknown> = async () => 'ok',
  authorize?: () => Promise<void>,
) => {
  const definition = { name: 'status', group: 'workspace', description: 'Service status', parametersSchema: schema };
  const bridge = new AcpWorkspaceBridge(
    ['status'],
    { getSchema: () => definition, execute: async (_name: string, args: Record<string, unknown>) => effect(args) } as any,
    { get: () => definition } as any,
    {},
    undefined,
    undefined,
    undefined,
    undefined,
    new Map(),
    'project-1',
    authorize,
    'agent-1',
    'run-1',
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
describe('ACP workspace Action Surface transport', () => {
  it('opens a session-authenticated MCP transport and exposes choice instead of raw tools', async () => {
    const fixture = await create();
    expect(fixture.config.name).toBe('lilka-workspace');
    const tools = await fixture.tools();
    expect(tools.map((tool: any) => tool.name)).toEqual(['choice']);
    expect(tools[0].inputSchema.properties.choice.enum).toContain('tools:search');
  });
  it('requires discovery then executes only an offered action', async () => {
    let effects = 0;
    const fixture = await create(undefined, async () => {
      effects++;
      return 'healthy';
    });
    const skipped = await fixture.call('choice', { choice: 'tools:execute:status' });
    expect(skipped.status).toBe(400);
    expect(effects).toBe(0);
    await fixture.call('choice', { choice: 'tools:search' });
    const result = await fixture.call('choice', { choice: 'tools:execute:status' });
    expect(result.body.result.outcome.result).toBe('healthy');
    expect(effects).toBe(1);
  });
  it('rejects direct tool names and arbitrary arguments', async () => {
    let effects = 0;
    const fixture = await create(undefined, async () => {
      effects++;
      return 'ok';
    });
    expect((await fixture.call('status', { path: '/secret' })).status).toBe(400);
    expect(effects).toBe(0);
  });
  it('materializes a target and accepts only generated content after choice', async () => {
    const calls: Record<string, unknown>[] = [];
    const fixture = await create(
      {
        type: 'object',
        properties: { target: { type: 'string', const: 'staging' }, content: { type: 'string' } },
        required: ['target', 'content'],
        additionalProperties: false,
      },
      async (args) => {
        calls.push(args);
        return 'saved';
      },
    );
    await fixture.call('choice', { choice: 'tools:search' });
    const selected = await fixture.call('choice', { choice: 'tools:execute:status' });
    expect(selected.body.result.generationRequired).toBe(true);
    expect(calls).toHaveLength(0);
    expect((await fixture.tools()).map((tool: any) => tool.name)).toEqual(['provide_generated_fields']);
    expect((await fixture.call('choice', { choice: 'tools:search' })).status).toBe(400);
    const result = await fixture.call('provide_generated_fields', { content: 'approved content' });
    expect(result.body.result.outcome.success).toBe(true);
    expect(calls[0]).toMatchObject({
      target: 'staging',
      content: 'approved content',
      __activeProjectId: 'project-1',
      __activeAgentId: 'agent-1',
      __generationRunId: 'run-1',
    });
  });
  it('rechecks server authorization before a dispatched effect', async () => {
    let effects = 0;
    const fixture = await create(
      undefined,
      async () => {
        effects++;
      },
      async () => {
        throw new Error('Permission revoked');
      },
    );
    await fixture.call('choice', { choice: 'tools:search' });
    const result = await fixture.call('choice', { choice: 'tools:execute:status' });
    expect(result.body.result.outcome.success).toBe(false);
    expect(result.body.result.outcome.error).toContain('Permission revoked');
    expect(effects).toBe(0);
  });
  it('rejects requests without the session token', async () => {
    const fixture = await create();
    expect((await fetch(`${fixture.env.LILKA_WORKSPACE_URL}/tools`)).status).toBe(401);
  });
  it('refreshes discovery when a new user objective starts', async () => {
    const fixture = await create();
    await fixture.call('choice', { choice: 'tools:search' });
    fixture.bridge.setObjective('New objective');
    const tools = await fixture.tools();
    expect(tools[0].inputSchema.properties.choice.enum).toContain('tools:search');
  });
});
