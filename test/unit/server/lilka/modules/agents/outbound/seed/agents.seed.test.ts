import { describe, expect, it, mock } from 'bun:test';
import { AgentSeed } from '@/server/lilka/agents/outbound/seed/agents.seed';

describe('AgentSeed', () => {
  it('migrates the legacy Lilka default agent to Assistente Geral', async () => {
    const queryAgentsUseCase = {
      execute: mock(async () => [{ id: 'agent-legacy', name: 'Lilka' }]),
    };
    const createAgentUseCase = {
      execute: mock(async () => undefined),
    };
    const updateAgentUseCase = {
      execute: mock(async () => undefined),
    };
    const seed = new AgentSeed(queryAgentsUseCase as any, createAgentUseCase as any, updateAgentUseCase as any);

    await seed.onApplicationBootstrap();

    expect(updateAgentUseCase.execute).toHaveBeenCalledWith(
      'agent-legacy',
      expect.objectContaining({
        name: 'Assistente Geral',
      }),
    );
    expect(createAgentUseCase.execute).not.toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Assistente Geral',
      }),
    );
  });
});
