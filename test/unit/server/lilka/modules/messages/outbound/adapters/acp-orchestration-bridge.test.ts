import { afterEach, describe, expect, it } from 'bun:test';
import { AcpOrchestrationBridge } from '@/server/lilka/messages/outbound/adapters/acp-orchestration-bridge';

const bridges: AcpOrchestrationBridge[] = [];
afterEach(async () => {
  await Promise.all(bridges.splice(0).map((bridge) => bridge.close()));
});
const fixture = async (surfaceConfig?: { maxActions?: number; maxSteps?: number; providerTimeoutMs?: number }) => {
  let commentEffects = 0;
  const bridge = new AcpOrchestrationBridge(
    {
      terminalStep: true,
      completionMode: 'task_terminal',
      finalStepId: 'final',
      failStepId: 'fail',
      allowedNextStepIds: ['final', 'fail'],
      stepCatalog: [
        { id: 'final', name: 'Final' },
        { id: 'fail', name: 'Failed' },
      ],
      postTaskComment: async () => {
        commentEffects++;
        return { success: true };
      },
      listTaskComments: async () => ({ comments: [], nextCursor: null }),
    },
    { config: surfaceConfig },
  );
  bridges.push(bridge);
  const config = await bridge.open();
  const env = Object.fromEntries(config.env.map((item) => [item.name, item.value]));
  const headers = { authorization: `Bearer ${env.LILKA_ORCHESTRATION_TOKEN}`, 'content-type': 'application/json' };
  const tools = async () => {
    const response = await fetch(`${env.LILKA_ORCHESTRATION_URL}/tools`, { headers });
    return ((await response.json()) as any).tools;
  };
  const call = async (name: string, args: Record<string, unknown>) => {
    const response = await fetch(`${env.LILKA_ORCHESTRATION_URL}/intent`, { method: 'POST', headers, body: JSON.stringify({ name, arguments: args }) });
    return { status: response.status, body: (await response.json()) as any };
  };
  return { bridge, tools, call, effects: () => commentEffects };
};
describe('ACP orchestration Action Surface transport', () => {
  it('requires discovery and exposes authorized routes through choice only', async () => {
    const f = await fixture();
    expect((await f.tools())[0].inputSchema.properties.choice.enum).toEqual(['orchestration:discover']);
    await f.call('choice', { choice: 'orchestration:discover' });
    const tools = await f.tools();
    expect(tools[0].name).toBe('choice');
    expect(tools[0].description).toContain('Final');
    expect(tools[0].description).not.toContain('unknown-target');
  });
  it('materializes the route then generates only its instruction', async () => {
    const f = await fixture();
    await f.call('choice', { choice: 'orchestration:discover' });
    const tools = await f.tools();
    const route = JSON.parse(tools[0].description).actions.find((action: { label: string }) => action.label === 'Route task to Final (concluído)').id;
    const chosen = await f.call('choice', { choice: route });
    expect(chosen.body.result.generationRequired).toBe(true);
    expect(f.bridge.drain()).toEqual([]);
    const result = await f.call('provide_generated_fields', { instruction: 'Work completed' });
    expect(result.body.result.outcome.success).toBe(true);
    expect(f.bridge.drain()[0]).toMatchObject({ toolName: 'send_task', input: { targetStepId: 'final', label: 'concluído', instruction: 'Work completed' } });
  });
  it('rejects generating a route field after selecting a fixed route', async () => {
    const f = await fixture();
    await f.call('choice', { choice: 'orchestration:discover' });
    const tools = await f.tools();
    const route = JSON.parse(tools[0].description).actions.find((action: { label: string }) => action.label === 'Route task to Final (concluído)').id;
    await f.call('choice', { choice: route });
    const result = await f.call('provide_generated_fields', { instruction: 'Work completed', targetStepId: 'secret' });
    expect(result.body.result.outcome.success).toBe(false);
    expect(f.bridge.drain()).toEqual([]);
  });
  it('does not accept legacy unconstrained orchestration intents', async () => {
    const f = await fixture();
    expect((await f.call('send_task', { instruction: 'Execute', targetStepId: 'secret' })).status).toBe(400);
    expect(f.bridge.drain()).toEqual([]);
  });
  it('generates a comment only after the comment action was chosen', async () => {
    const f = await fixture();
    await f.call('choice', { choice: 'orchestration:discover' });
    await f.call('choice', { choice: 'orchestration:comment' });
    expect(f.effects()).toBe(0);
    await f.call('provide_generated_fields', { body: 'Evidence recorded' });
    expect(f.effects()).toBe(1);
    expect(f.bridge.drain()[0]).toMatchObject({ toolName: 'post_task_comment', input: { body: 'Evidence recorded' } });
  });
});

it('honors explicit orchestration surface and step limits', async () => {
  const f = await fixture({ maxActions: 4, maxSteps: 2, providerTimeoutMs: 100 });
  await f.call('choice', { choice: 'orchestration:discover' });
  const exposed = await f.tools();
  expect(exposed[0].inputSchema.properties.choice.enum.length).toBeLessThanOrEqual(4);
  await f.call('choice', { choice: 'orchestration:comments' });
  expect(await f.tools()).toEqual([]);
  expect((await f.call('choice', { choice: 'orchestration:comment' })).status).toBe(400);
});
