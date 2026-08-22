import { describe, expect, it } from 'bun:test';
import { QueryAcpRegistryUseCase } from '@/server/lilka/acps/domain/use-cases/query-acp-registry.use-case';

const loggerStub = { info: () => {}, debug: () => {} } as any;

describe('QueryAcpRegistryUseCase', () => {
  it('marks installed registry agents with provider id', async () => {
    let fetchRegistryCalled = false;

    const useCase = new QueryAcpRegistryUseCase(
      loggerStub,
      {
        listCatalog: async () => ({
          version: '1.0.0',
          agents: [
            {
              id: 'kiro-cli',
              name: 'Kiro',
              version: 'latest',
              description: 'Kiro CLI',
              featured: true,
              distributionType: 'path' as const,
              installedProviderId: 'provider-1',
            },
            {
              id: 'codex-acp',
              name: 'Codex',
              version: '1.1.9',
              description: 'Codex',
              featured: false,
              distributionType: 'npx' as const,
            },
          ],
        }),
        fetchRegistry: async () => {
          fetchRegistryCalled = true;
          return { version: '1.0.0', agents: [] };
        },
      } as any,
      {
        findAll: async () => [{ id: 'provider-1', registryId: 'kiro-cli' }],
      } as any,
    );

    const result = await useCase.execute();

    expect(fetchRegistryCalled).toBe(false);
    expect(result.version).toBe('1.0.0');
    expect(result.agents.find((agent) => agent.id === 'kiro-cli')?.installedProviderId).toBe('provider-1');
    expect(result.agents.find((agent) => agent.id === 'codex-acp')?.installedProviderId).toBeUndefined();
  });
});
