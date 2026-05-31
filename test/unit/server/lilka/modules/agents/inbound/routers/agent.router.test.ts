import { describe, expect, it } from 'bun:test';
import { AgentRouter } from '@/server/lilka/agents/inbound/routers/agent.router';
import type { UUID } from '@/server/shared/types/uuid';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const agentId = '00000000-0000-0000-0000-000000000401' as UUID;

const buildRouter = (overrides: Partial<Record<string, { execute: (...args: any[]) => any }>>) =>
  new AgentRouter(
    createPinoLoggerMock() as any,
    (overrides.queryAgents ?? { execute: async () => [] }) as any,
    (overrides.queryAgentById ?? { execute: async () => null }) as any,
    (overrides.createAgent ?? { execute: async () => ({}) }) as any,
    (overrides.updateAgent ?? { execute: async () => null }) as any,
    (overrides.deleteAgent ?? { execute: async () => undefined }) as any,
  );

describe('AgentRouter', () => {
  it('delegates queryAgents to use-case', async () => {
    const agents = [
      {
        id: agentId,
        name: 'Agent',
        description: 'Test agent',
        systemPrompt: 'You are a test agent',
        toolUseMode: 'direct',
        skillUseMode: 'direct',
        mcpUseMode: 'direct',
      },
    ] as any[];
    const router = buildRouter({ queryAgents: { execute: async () => agents } });

    const result = await router.queryAgents();
    expect(result).toEqual([
      expect.objectContaining({
        id: agentId,
        name: 'Agent',
        model: null,
      }),
    ]);
  });

  it('delegates queryAgentById to use-case', async () => {
    const router = buildRouter({
      queryAgentById: {
        execute: async (id: UUID) => ({
          id,
          name: 'Test',
          description: 'Test agent',
          systemPrompt: 'You are a test agent',
          toolUseMode: 'direct',
          skillUseMode: 'direct',
          mcpUseMode: 'direct',
        }),
      },
    });

    const result = await router.queryAgentById({ id: agentId });
    expect((result as any).id).toBe(agentId);
  });
});
