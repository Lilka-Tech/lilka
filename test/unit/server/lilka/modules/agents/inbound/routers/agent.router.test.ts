import { describe, expect, it } from 'bun:test';
import { AgentFormatter } from '@/server/lilka/agents/inbound/formatters/agent.formatter';
import { AgentRouter } from '@/server/lilka/agents/inbound/routers/agent.router';
import { DomainErrorMapper } from '@/server/shared/common/middleware/domain-error.mapper';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const buildRouter = (overrides: Partial<Record<string, { execute: (...args: any[]) => any }>>) =>
  new AgentRouter(
    createPinoLoggerMock() as any,
    (overrides.queryAgents ?? { execute: async () => [] }) as any,
    (overrides.queryAgentById ?? { execute: async () => null }) as any,
    (overrides.createAgent ?? { execute: async () => ({}) }) as any,
    (overrides.updateAgent ?? { execute: async () => null }) as any,
    (overrides.deleteAgent ?? { execute: async () => undefined }) as any,
    new AgentFormatter(),
    new DomainErrorMapper(),
  );

describe('AgentRouter', () => {
  it('delegates queryAgents to use-case', async () => {
    const agents = [{ id: '1', name: 'Agent' }] as any[];
    const router = buildRouter({ queryAgents: { execute: async () => agents } });

    const result = await router.queryAgents();
    expect(result).toEqual(agents.map((a) => ({ ...a, inputModalities: null, outputModalities: null })));
  });

  it('delegates queryAgentById to use-case', async () => {
    const router = buildRouter({
      queryAgentById: { execute: async (id: string) => [{ id, name: 'Test' }, null] },
    });

    const result = await router.queryAgentById({ id: '1' });
    expect((result as any).id).toBe('1');
  });
});
