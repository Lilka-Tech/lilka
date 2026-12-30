import { afterEach, describe, expect, it } from 'bun:test';
import { AcpOrchestrationBridge } from '@/server/lilka/messages/outbound/adapters/acp-orchestration-bridge';

const bridges: AcpOrchestrationBridge[] = [];
afterEach(async () => {
  await Promise.all(bridges.splice(0).map((bridge) => bridge.close()));
});
const fixture = async (completionMode: 'task_terminal' | 'quality_gate' | 'parallel_branch' = 'task_terminal') => {
  let commentEffects = 0;
  const bridge = new AcpOrchestrationBridge({
    terminalStep: completionMode === 'task_terminal',
    completionMode,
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
  });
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
describe('ACP orchestration direct tools', () => {
  it('lists named tools with a bounded route schema', async () => {
    const f = await fixture();
    const tools = await f.tools();
    expect(tools.map((tool: any) => tool.name)).toEqual(['send_task', 'post_task_comment', 'list_task_comments']);
    expect(tools[0].inputSchema.properties.targetStepId.enum).toContain('final');
  });
  for (const mode of ['quality_gate', 'parallel_branch'] as const) {
    it(`keeps comments but neither offers nor accepts send_task in ${mode}`, async () => {
      const f = await fixture(mode);
      expect((await f.tools()).map((tool: { name: string }) => tool.name)).toEqual(['post_task_comment', 'list_task_comments']);
      expect((await f.call('send_task', { targetStepId: 'final', label: 'concluído', instruction: 'Done' })).status).toBe(400);
      expect(f.bridge.drain()).toEqual([]);
    });
  }
  it('requires a walkthrough for completion and passes verification evidence through the bridge', async () => {
    const f = await fixture();
    const target = { targetStepId: 'final', label: 'concluído', instruction: 'Work completed' };
    expect((await f.call('send_task', target)).body.result.code).toBe('SEND_TASK_WALKTHROUGH_REQUIRED');
    f.bridge.drain();
    const input = {
      ...target,
      observations: 'Export checked',
      artifacts: ['export.csv'],
      verification: '510 unique rows',
      walkthrough: 'Verified the final export across the page boundary.',
    };
    const result = await f.call('send_task', input);
    expect(result.status).toBe(200);
    expect(result.body.result.success).toBe(true);
    expect(f.bridge.drain()[0]).toMatchObject({ toolName: 'send_task', input });
  });
  it('rejects invalid routes without reporting success', async () => {
    const f = await fixture();
    const result = await f.call('send_task', { targetStepId: 'secret', instruction: 'Work completed' });
    expect(result.body.result.success).toBe(false);
  });
  it('executes named comments without requiring Action Surface discovery', async () => {
    const f = await fixture();
    const result = await f.call('post_task_comment', { body: 'Evidence recorded' });
    expect(result.status).toBe(200);
    expect(f.effects()).toBe(1);
    expect(f.bridge.drain()[0]).toMatchObject({ toolName: 'post_task_comment', input: { body: 'Evidence recorded' } });
  });
  it('rejects invented tool names and missing comment content', async () => {
    const f = await fixture();
    expect((await f.call('choice', { choice: 'orchestration:discover' })).status).toBe(400);
    expect((await f.call('post_task_comment', {})).status).toBe(400);
    expect(f.effects()).toBe(0);
  });
});
