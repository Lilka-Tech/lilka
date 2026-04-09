import { describe, expect, it } from 'bun:test';
import { AgentRouter } from '@/server/modules/lilka/agents/inbound/routers/agent.router';

describe('AgentRouter', () => {
  it('delegates queryAgents to service', async () => {
    const agents = [{ id: '1', name: 'Agent' }] as any[];

    const router = new AgentRouter({
      queryAgents: async () => agents,
    } as any);

    const result = await router.queryAgents();
    expect(result).toEqual(
      agents.map((a) => ({ ...a, inputModalities: null, outputModalities: null })),
    );
  });

  it('delegates queryAgentById to service', async () => {
    const router = new AgentRouter({
      queryAgentById: async (id: string) => ({ id, name: 'Test' }),
    } as any);

    const result = await router.queryAgentById('1');
    expect((result as any).id).toBe('1');
  });
});
