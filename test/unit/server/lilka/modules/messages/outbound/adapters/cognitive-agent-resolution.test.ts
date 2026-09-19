import { expect, mock, test } from 'bun:test';
import { AgentAdapter } from '@/server/lilka/messages/outbound/adapters/agent.adapter';
import { CognitivePolicySchema } from '@/server/shared/types/cognitive-policy';

for (const controller of ['closed', 'generative'] as const)
  test(`CRU-01/03 explicit ${controller} Agent resolves without a legacy model or ACP binding`, async () => {
    const agent = { id: 'agent', model: null, cognitivePolicy: CognitivePolicySchema.parse({ version: 1, controller, routes: {} }) };
    const bind = mock(async () => {
      throw new Error('legacy binding must not run');
    });
    const adapter = new AgentAdapter({ info() {}, debug() {}, error() {} } as never, { execute: async () => agent } as never, { resolveAgent: bind } as never);
    expect(await adapter.queryAgentById('agent')).toBe(agent);
    expect(bind).not.toHaveBeenCalled();
  });

test('CRU-01 legacy Agent still requires its configured model', async () => {
  const adapter = new AgentAdapter(
    { info() {}, debug() {}, error() {} } as never,
    { execute: async () => ({ id: 'legacy', model: null }) } as never,
    {} as never,
  );
  await expect(adapter.queryAgentById('legacy')).rejects.toThrow('no model configured');
});
