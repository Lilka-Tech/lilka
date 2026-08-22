import { describe, expect, it } from 'bun:test';
import { QueryAgentsUseCase } from '@/server/lilka/agents/domain/use-cases/query-agents.use-case';

describe('QueryAgentsUseCase', () => {
  it('delegates to the repository findAll', async () => {
    let called = false;

    const repositoryMock = {
      findAllAgents: async () => {
        called = true;
        return [];
      },
    };

    const loggerMock = {
      info: () => {},
      warn: () => {},
      error: () => {},
      debug: () => {},
    };

    const useCase = new QueryAgentsUseCase(loggerMock as any, repositoryMock as any);

    const result = await useCase.execute();

    expect(called).toBe(true);
    expect(result).toEqual([]);
  });
});
