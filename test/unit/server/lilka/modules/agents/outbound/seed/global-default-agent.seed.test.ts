import { describe, expect, it, mock } from 'bun:test';
import { GlobalDefaultAgentSeed } from '@/server/lilka/agents/outbound/seed/global-default-agent.seed';

function setup(agents: { name: string; scopeProjectId?: string | null }[]) {
  const createAgent = mock(async (input: unknown) => input);
  const seed = new GlobalDefaultAgentSeed({ execute: async () => agents } as never, { execute: createAgent } as never);
  return { seed, createAgent };
}

describe('GlobalDefaultAgentSeed', () => {
  it('keeps the existing global lilkagent', async () => {
    const { seed, createAgent } = setup([{ name: 'lilkagent', scopeProjectId: null }]);
    await seed.runBootstrap();
    expect(createAgent).not.toHaveBeenCalled();
  });

  it('creates one global agent when only project-scoped copies exist', async () => {
    const { seed, createAgent } = setup([{ name: 'lilkagent', scopeProjectId: 'project-1' }]);
    await seed.runBootstrap();
    expect(createAgent).toHaveBeenCalledWith(expect.objectContaining({ name: 'lilkagent', scopeType: 'global', scopeProjectId: null }));
  });

  it('creates the global agent on a fresh installation', async () => {
    const { seed, createAgent } = setup([]);
    await seed.runBootstrap();
    expect(createAgent).toHaveBeenCalledTimes(1);
  });
});
