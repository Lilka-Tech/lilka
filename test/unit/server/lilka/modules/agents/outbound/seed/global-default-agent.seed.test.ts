import { describe, expect, it, mock } from 'bun:test';
import { GlobalDefaultAgentSeed } from '@/server/lilka/agents/outbound/seed/global-default-agent.seed';

function setup(agents: { name: string; scopeProjectId?: string | null }[], dataSource?: unknown) {
  const createAgent = mock(async (input: unknown) => input);
  const seed = new GlobalDefaultAgentSeed({ execute: async () => agents } as never, { execute: createAgent } as never, dataSource as never);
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
    expect(createAgent).toHaveBeenCalledWith(expect.objectContaining({ name: 'lilkagent', scopeType: 'global', scopeProjectId: null }), {
      nativeIdentityMigration: true,
    });
  });

  it('creates the global agent on a fresh installation', async () => {
    const { seed, createAgent } = setup([]);
    await seed.runBootstrap();
    expect(createAgent).toHaveBeenCalledTimes(1);
  });

  it('removes retired seeded system agents on bootstrap', async () => {
    const queries: string[] = [];
    const deletedFilters: unknown[] = [];
    const deleteRepo = mock(async (filter: unknown) => {
      deletedFilters.push(filter);
    });
    const fakeDataSource = {
      isInitialized: true,
      getRepository: () => ({
        find: async () => [{ id: 'retired-1' }, { id: 'retired-2' }],
      }),
      transaction: async (cb: (manager: unknown) => Promise<unknown>) =>
        cb({
          query: async (sql: string) => {
            queries.push(sql);
          },
          getRepository: () => ({ delete: deleteRepo }),
        }),
    };

    const { seed } = setup([{ name: 'lilkagent', scopeProjectId: null }], fakeDataSource);
    await seed.runBootstrap();

    expect(queries.some((sql) => sql.startsWith('UPDATE step_entity SET agentId = NULL'))).toBe(true);
    expect(deleteRepo).toHaveBeenCalledTimes(1);
    expect(deletedFilters).toHaveLength(1);
  });
});
