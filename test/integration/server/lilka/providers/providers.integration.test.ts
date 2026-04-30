import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { ProviderService } from '@/server/lilka/providers/domain/services/provider.service';
import { createTestApp, modules } from '../setup';

let app: any;
let service: ProviderService;

beforeAll(async () => {
  ({ app } = await createTestApp([modules.providers, modules.models]));
  service = app.get(ProviderService);
});

afterAll(async () => {
  await app.close();
});

describe('ProviderService integration', () => {
  let providerId: string;

  it('creates a provider', async () => {
    const provider = await service.createProvider({
      name: 'custom-test-provider',
      baseUrl: 'https://api.custom.com/v1',
    });
    expect(provider.id).toBeDefined();
    expect(provider.name).toBe('custom-test-provider');
    providerId = provider.id;
  });

  it('queries all providers', async () => {
    const all = await service.queryProviders();
    expect(all.length).toBeGreaterThanOrEqual(1);
  });

  it('queries provider by id', async () => {
    const found = await service.queryProviderById(providerId);
    expect(found).not.toBeNull();
    expect(found!.name).toBe('custom-test-provider');
  });

  it('updates a provider', async () => {
    const updated = await service.updateProvider({ id: providerId, name: 'custom-test-provider-updated' });
    expect(updated).not.toBeNull();
    expect(updated!.name).toBe('custom-test-provider-updated');
  });

  it('returns null when updating non-existent provider', async () => {
    const result = await service.updateProvider({
      id: '00000000-0000-0000-0000-000000000000',
      name: 'non-existent-provider',
    });
    expect(result).toBeNull();
  });

  it('deletes a provider', async () => {
    await service.deleteProvider(providerId);
    const found = await service.queryProviderById(providerId);
    expect(found).toBeNull();
  });
});
