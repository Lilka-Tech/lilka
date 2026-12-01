import { describe, expect, it } from 'bun:test';
import { QueryModelsUseCase } from '@/server/lilka/models/domain/use-cases/query-models.use-case';

const loggerMock = {
  info: () => {},
  warn: () => {},
  error: () => {},
  debug: () => {},
};

// A connected GitHub Copilot subscription connection is always eligible for account model sync.
const copilotConnection = {
  id: 'conn-1',
  providerName: 'github-copilot-account',
  status: 'connected',
};

function buildUseCase(overrides: { discover?: () => Promise<any[]>; syncAccount?: (...args: any[]) => Promise<void> } = {}) {
  const syncCalls: string[] = [];
  const modelsRepository = {
    findAll: async () => [],
    syncAccountProviderModels: async (providerName: string) => {
      syncCalls.push(providerName);
      await overrides.syncAccount?.();
    },
  };
  const oauthConnectionsRepository = {
    findAll: async () => [copilotConnection],
    updateStatus: async () => undefined,
  };
  const discovery = {
    discoverModels: overrides.discover ?? (async () => [{ id: 'm', name: 'M' }]),
  };
  const useCase = new QueryModelsUseCase(loggerMock as any, modelsRepository as any, oauthConnectionsRepository as any, discovery as any);
  return { useCase, syncCalls };
}

describe('QueryModelsUseCase', () => {
  it('delegates to repository findAll', async () => {
    const useCase = new QueryModelsUseCase(
      loggerMock as any,
      { findAll: async () => [] } as any,
      { findAll: async () => [] } as any,
      { discoverModels: async () => [] } as any,
    );

    const result = await useCase.execute();
    expect(result).toEqual([]);
  });

  it('throttles connected-account model discovery on repeated execute() calls (TTL)', async () => {
    const { useCase, syncCalls } = buildUseCase();
    await useCase.execute();
    await useCase.execute();
    // Second execute() is within the TTL window, so discovery runs only once.
    expect(syncCalls).toEqual(['github-copilot-account']);
  });

  it('forces connected-account re-discovery when syncAccountModels(true) bypasses the TTL', async () => {
    const { useCase, syncCalls } = buildUseCase();
    await useCase.execute(); // primes the TTL timestamp
    await useCase.syncAccountModels(true); // forced: must run again despite TTL
    expect(syncCalls).toEqual(['github-copilot-account', 'github-copilot-account']);
  });
});

it('preserves generic local and custom provider models without mutating repository results', async () => {
  const models = [
    { id: 'local', provider: { name: 'lmstudio' } },
    { id: 'custom', provider: { name: 'Custom local gateway' } },
  ];
  const useCase = new QueryModelsUseCase(loggerMock as any, { findAll: async () => models } as any, { findAll: async () => [] } as any, {} as any);
  expect((await useCase.execute()).map((model) => model.id)).toEqual(['local', 'custom']);
  expect(models).toHaveLength(2);
});
