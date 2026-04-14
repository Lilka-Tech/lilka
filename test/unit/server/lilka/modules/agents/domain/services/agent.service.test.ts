import { describe, expect, it } from 'bun:test';
import { AgentService } from '@/server/lilka/agents/domain/services/agent.service';

describe('AgentService', () => {
  it('delegates queryAgents to the repository findAll', async () => {
    let called = false;

    const repositoryMock = {
      findAll: async () => {
        called = true;
        return [];
      },
    };

    const service = new AgentService(repositoryMock as any, {} as any, {} as any);

    const result = await service.queryAgents();

    expect(called).toBe(true);
    expect(result).toEqual([]);
  });
});
