import { describe, expect, it } from 'bun:test';
import { ConflictException } from '@nestjs/common';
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

  it('removes obsolete custom providers before seeding', async () => {
    const deleted: string[] = [];
    const providersRepository = {
      findAll: async () => [
        { id: 'landing-demo', name: 'Landing Demo Local', baseUrl: 'http://localhost:9999/v1' },
        { id: 'existing-openai', name: ProviderName.OPENAI, baseUrl: 'https://api.openai.com/v1' },
      ],
    };
    const deleteProviderUseCase = {
      execute: async (id: string) => {
        deleted.push(id);
      },
    };
    const createProviderUseCase = { execute: async () => ({ id: 'new', name: 'x', baseUrl: 'y' }) };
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

    expect(deleted).toEqual(['landing-demo']);
  });

  it('keeps startup healthy when an obsolete provider is still referenced', async () => {
    // A shared Harness (or agent/preference/active execution) pins a model of an
    // obsolete provider. Deletion is blocked by the reference guard, but the
    // service must still boot and seed the official providers.
    const created: string[] = [];
    const providersRepository = {
      findAll: async () => [{ id: 'landing-demo', name: 'Landing Demo Local', baseUrl: 'http://localhost:9999/v1' }],
    };
    const deleteProviderUseCase = {
      execute: async () => {
        throw new ConflictException(
          'Não é possível excluir o provider: modelos ainda utilizados por agentes, preferências, Harness ou execução ativa: qwen/qwen3.8-27b (5b2f8682-bab7-4d19-8a5b-2973b61ab252). Atualize essas referências antes de excluir. Nenhum recurso foi alterado.',
        );
      },
    };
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

    await expect(seed.seed()).resolves.toBeUndefined();
    // The obsolete provider survives, and official providers are still seeded.
    expect(created).toContain(ProviderName.OPENAI);
  });

  it('propagates unexpected errors while cleaning up obsolete providers', async () => {
    const providersRepository = {
      findAll: async () => [{ id: 'landing-demo', name: 'Landing Demo Local', baseUrl: 'http://localhost:9999/v1' }],
    };
    const deleteProviderUseCase = {
      execute: async () => {
        throw new Error('disk failure');
      },
    };
    const createProviderUseCase = { execute: async () => ({ id: 'new', name: 'x', baseUrl: 'y' }) };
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

    await expect(seed.seed()).rejects.toThrow('disk failure');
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
});
