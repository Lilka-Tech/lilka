import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { createE2EApp, e2eModules } from './setup';
import { ProviderService } from '@/server/modules/lilka/providers/domain/services/provider.service';

let app: any;
let service: ProviderService;

beforeAll(async () => {
  ({ app } = await createE2EApp([e2eModules.providers, e2eModules.models]));
  service = app.get(ProviderService);
});

afterAll(async () => {
  await app.close();
});

describe('Providers E2E', () => {
  let providerId: string;

  it('creates a provider', async () => {
    const provider = await service.createProvider({
      name: 'OpenAI',
      baseUrl: 'https://api.openai.com/v1',
    });
    expect(provider.id).toBeDefined();
    providerId = provider.id;
  });

  it('queries providers', async () => {
    const all = await service.queryProviders();
    expect(all.length).toBeGreaterThanOrEqual(1);
  });

  it('queries by id', async () => {
    const found = await service.queryProviderById(providerId);
    expect(found).not.toBeNull();
  });

  it('updates provider', async () => {
    const updated = await service.updateProvider({ id: providerId, name: 'Updated' });
    expect(updated!.name).toBe('Updated');
  });

  it('deletes provider', async () => {
    await service.deleteProvider(providerId);
    const found = await service.queryProviderById(providerId);
    expect(found).toBeNull();
  });
});
