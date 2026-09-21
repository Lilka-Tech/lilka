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

test('project Harness policy replaces an explicit legacy agent policy', async () => {
  const legacyPolicy = CognitivePolicySchema.parse({ version: 1, controller: 'closed', routes: {} });
  const projectPolicy = CognitivePolicySchema.parse({
    version: 1,
    controller: 'closed',
    routes: {
      loop: {
        engines: [{ kind: 'decision', id: '11111111-1111-4111-8111-111111111111' }],
        fallbackOn: ['low_confidence'],
        onUnsupported: 'error',
        escalateTo: 'generation',
      },
      generation: {
        engines: [{ kind: 'model', id: '22222222-2222-4222-8222-222222222222' }],
        fallbackOn: ['error'],
        onUnsupported: 'error',
      },
    },
  });
  const agent = { id: 'agent', scopeProjectId: 'project', model: null, cognitivePolicy: legacyPolicy, resolvedCognitiveEngines: [] };
  const adapter = new AgentAdapter(
    { info() {}, debug() {}, error() {} } as never,
    { execute: async () => agent } as never,
    { resolveAgent: async () => agent } as never,
    { resolveEffectivePolicy: async () => projectPolicy } as never,
    { execute: async () => [] } as never,
  );

  expect((await adapter.queryAgentById('agent')).cognitivePolicy).toEqual(projectPolicy);
});
