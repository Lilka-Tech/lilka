import { expect, test } from 'bun:test';
import { AgentAdapter } from '@/server/lilka/messages/outbound/adapters/agent.adapter';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';

test('CRP-33: loading a closed agent without a model does not initialize ACP bindings', async () => {
  const agent = { id: 'closed-agent', model: null, executionStrategy: ExecutionStrategy.SYSTEM_1_ONLY, acpCommand: 'external-agent' };
  let resolved = false;
  const adapter = new AgentAdapter(
    { info() {}, debug() {}, error() {} } as never,
    { execute: async () => agent } as never,
    {
      resolveAgent: async () => {
        resolved = true;
        throw new Error('ACP must not initialize');
      },
    } as never,
  );
  expect(await adapter.queryAgentById(agent.id)).toBe(agent as never);
  expect(resolved).toBe(false);
});

test('CRP-37: generative agents still reject a missing model', async () => {
  const adapter = new AgentAdapter(
    { info() {}, debug() {}, error() {} } as never,
    { execute: async () => ({ id: 'traditional', model: null, executionStrategy: ExecutionStrategy.SYSTEM_2_ONLY }) } as never,
    {
      resolveAgent: async () => {
        throw new Error('No valid configuration');
      },
    } as never,
  );
  await expect(adapter.queryAgentById('traditional')).rejects.toThrow('Agent traditional has no model configured');
});
