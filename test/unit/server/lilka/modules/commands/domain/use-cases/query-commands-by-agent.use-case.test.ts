import { describe, expect, it } from 'bun:test';
import { QueryCommandsByAgentUseCase } from '@/server/lilka/commands/domain/use-cases/query-commands-by-agent.use-case';

const loggerStub = { info: () => {} } as any;

describe('QueryCommandsByAgentUseCase', () => {
  it('queries commands by agent id', async () => {
    let capturedAgentId: string | undefined;
    const useCase = new QueryCommandsByAgentUseCase(loggerStub, {
      findByAgentId: async (agentId: string) => {
        capturedAgentId = agentId;
        return [];
      },
    } as any);

    const commands = await useCase.execute('agent-1');
    expect(commands).toEqual([]);
    expect(capturedAgentId).toBe('agent-1');
  });
});
