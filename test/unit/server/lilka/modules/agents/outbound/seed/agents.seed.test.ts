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
      { nativeIdentityMigration: true },
    );
    expect(createAgentUseCase.execute).not.toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Assistente Geral',
      }),
      { nativeIdentityMigration: true },
    );
  });
  for (const name of ['Assistente Geral', 'Orch']) {
    for (const prompt of [
      '',
      'Responda só sobre meu projeto.',
      '## Lilka context\nMinha instrução personalizada.',
      'You are Orch, the orchestration agent of Lilka. Follow my custom rules.',
    ]) {
      it(`preserves the persisted ${name} prompt exactly: ${JSON.stringify(prompt)}`, async () => {
        const query = { execute: mock(async () => [{ id: 'custom', name, systemPrompt: prompt }]) };
        const update = { execute: mock(async (_id: string, _patch: Record<string, unknown>) => undefined) };
        const seed = new AgentSeed(query as any, { execute: mock(async () => undefined) } as any, update as any);
        await seed.onApplicationBootstrap();
        const patch = update.execute.mock.calls.find((call) => call[0] === 'custom')?.[1];
        expect(patch).toBeDefined();
        expect(patch).not.toHaveProperty('systemPrompt');
      });
    }
  }
});
