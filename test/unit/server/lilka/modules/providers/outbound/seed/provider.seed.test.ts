import { describe, expect, it } from 'bun:test';
import { ProvidersSeed } from '@/server/lilka/providers/outbound/seed/provider.seed';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';

describe('ProvidersSeed', () => {
  const loggerMock = { info: () => {}, warn: () => {}, debug: () => {} };

  it('seeds provider records', async () => {
    const created: string[] = [];
    const queryProvidersUseCase = {
      execute: async () => [{ id: 'existing-ollama', name: ProviderName.OLLAMA, baseUrl: 'http://localhost:11434/v1' }],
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
      queryProvidersUseCase as any,
      createProviderUseCase as any,
      syncAllModelsUseCase as any,
      modelCapabilitySeed as any,
    );

    await seed.seed();

    expect(created).toContain(ProviderName.OPENAI);
    expect(created).not.toContain(ProviderName.OLLAMA);
  });

  it('syncs models and capabilities on bootstrap after seeding providers', async () => {
    const calls: string[] = [];
    const queryProvidersUseCase = { execute: async () => [] };
    const createProviderUseCase = {
      execute: async (data: { name: string; baseUrl: string }) => {
        calls.push(`create:${data.name}`);
        return { id: `provider-${data.name}`, ...data };
      },
    };
    const syncAllModelsUseCase = {
      execute: async () => {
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
      queryProvidersUseCase as any,
      createProviderUseCase as any,
      syncAllModelsUseCase as any,
      modelCapabilitySeed as any,
    );

    await seed.onApplicationBootstrap();

    expect(calls.at(-2)).toBe('sync-models');
    expect(calls.at(-1)).toBe('sync-capabilities');
  });
});
