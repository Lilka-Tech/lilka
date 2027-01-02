import { describe, expect, it } from 'bun:test';
import { ProvidersSeed } from '@/server/lilka/providers/outbound/seed/provider.seed';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';

describe('ProvidersSeed', () => {
  const loggerMock = { info: () => {}, warn: () => {}, debug: () => {}, error: () => {} };

  it('seeds provider records', async () => {
    const created: string[] = [];
    const providersRepository = {
      findAll: async () => [{ id: 'existing-ollama', name: ProviderName.OLLAMA, baseUrl: 'http://localhost:11434/v1' }],
    };
    const deleteProviderUseCase = { execute: async () => {} };
    const createProviderUseCase = {
      execute: async (data: { name: string; baseUrl: string }) => {
        created.push(data.name);
        return { id: `provider-${data.name}`, ...data };
      },
    };
    const syncAllModelsUseCase = { execute: async () => ({ synced: 0, failed: [] }) };
    const modelCapabilitySeed = { syncCapabilities: async () => {} };

    const seed = new ProvidersSeed(
      loggerMock as any,
      providersRepository as any,
      deleteProviderUseCase as any,
      createProviderUseCase as any,
      syncAllModelsUseCase as any,
      modelCapabilitySeed as any,
    );

    await seed.seed();

    expect(created).toContain(ProviderName.OPENAI);
    expect(created).not.toContain(ProviderName.OLLAMA);
  });

  it('defers model and capability sync to the background after seeding providers on bootstrap', async () => {
    const calls: string[] = [];
    let releaseSync: (() => void) | undefined;
    const syncGate = new Promise<void>((resolve) => {
      releaseSync = resolve;
    });
    const providersRepository = { findAll: async () => [] };
    const deleteProviderUseCase = { execute: async () => {} };
    const createProviderUseCase = {
      execute: async (data: { name: string; baseUrl: string }) => {
        calls.push(`create:${data.name}`);
        return { id: `provider-${data.name}`, ...data };
      },
    };
    const syncAllModelsUseCase = {
      execute: async () => {
        await syncGate;
        calls.push('sync-models');
        return { synced: 1, failed: [] };
      },
    };
    const modelCapabilitySeed = {
      syncCapabilities: async () => {
        calls.push('sync-capabilities');
      },
    };

    const seed = new ProvidersSeed(
      loggerMock as any,
      providersRepository as any,
      deleteProviderUseCase as any,
      createProviderUseCase as any,
      syncAllModelsUseCase as any,
      modelCapabilitySeed as any,
    );

    await seed.onApplicationBootstrap();

    // Bootstrap resolved while the sync is still gated: it did not block readiness.
    expect(calls).not.toContain('sync-models');
    expect(calls).not.toContain('sync-capabilities');

    releaseSync?.();
    await seed.whenModelsSynced();

    expect(calls.at(-2)).toBe('sync-models');
    expect(calls.at(-1)).toBe('sync-capabilities');
  });

  it('isolates a background sync failure without rejecting bootstrap', async () => {
    const providersRepository = { findAll: async () => [] };
    const deleteProviderUseCase = { execute: async () => {} };
    const createProviderUseCase = {
      execute: async (data: { name: string; baseUrl: string }) => ({ id: `provider-${data.name}`, ...data }),
    };
    const syncAllModelsUseCase = {
      execute: async () => {
        throw new Error('network down');
      },
    };
    const modelCapabilitySeed = { syncCapabilities: async () => {} };

    const seed = new ProvidersSeed(
      loggerMock as any,
      providersRepository as any,
      deleteProviderUseCase as any,
      createProviderUseCase as any,
      syncAllModelsUseCase as any,
      modelCapabilitySeed as any,
    );

    await expect(seed.onApplicationBootstrap()).resolves.toBeUndefined();
    await expect(seed.whenModelsSynced()).resolves.toBeUndefined();
  });

  it('skips background model sync when LILKA_DISABLE_BACKGROUND_MODEL_SYNC is true', async () => {
    const previous = process.env.LILKA_DISABLE_BACKGROUND_MODEL_SYNC;
    process.env.LILKA_DISABLE_BACKGROUND_MODEL_SYNC = 'true';
    try {
      const created: string[] = [];
      let syncModelsCalled = false;
      let syncCapabilitiesCalled = false;

      const providersRepository = { findAll: async () => [] };
      const deleteProviderUseCase = { execute: async () => {} };
      const createProviderUseCase = {
        execute: async (data: { name: string; baseUrl: string }) => {
          created.push(data.name);
          return { id: `provider-${data.name}`, ...data };
        },
      };
      const syncAllModelsUseCase = {
        execute: async () => {
          syncModelsCalled = true;
          return { synced: 1, failed: [] };
        },
      };
      const modelCapabilitySeed = {
        syncCapabilities: async () => {
          syncCapabilitiesCalled = true;
        },
      };

      const seed = new ProvidersSeed(
        loggerMock as any,
        providersRepository as any,
        deleteProviderUseCase as any,
        createProviderUseCase as any,
        syncAllModelsUseCase as any,
        modelCapabilitySeed as any,
      );

      await seed.onApplicationBootstrap();
      await seed.whenModelsSynced();

      expect(created).toContain(ProviderName.OPENAI);
      expect(syncModelsCalled).toBe(false);
      expect(syncCapabilitiesCalled).toBe(false);
    } finally {
      if (previous === undefined) delete process.env.LILKA_DISABLE_BACKGROUND_MODEL_SYNC;
      else process.env.LILKA_DISABLE_BACKGROUND_MODEL_SYNC = previous;
    }
  });
});
