import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { ProviderService } from '@/server/modules/lilka/providers/domain/services/provider.service';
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
      name: 'OpenAI',
      baseUrl: 'https://api.openai.com/v1',
    });
    expect(provider.id).toBeDefined();
    expect(provider.name).toBe('OpenAI');
    providerId = provider.id;
  });

  it('queries all providers', async () => {
    const all = await service.queryProviders();
    expect(all.length).toBeGreaterThanOrEqual(1);
  });

  it('queries provider by id', async () => {
    const found = await service.queryProviderById(providerId);
    expect(found).not.toBeNull();
    expect(found!.name).toBe('OpenAI');
  });

  it('updates a provider', async () => {
    const updated = await service.updateProvider({ id: providerId, name: 'OpenAI Updated' });
    expect(updated).not.toBeNull();
    expect(updated!.name).toBe('OpenAI Updated');
  });

  it('returns null when updating non-existent provider', async () => {
    const result = await service.updateProvider({
      id: '00000000-0000-0000-0000-000000000000',
      name: 'X',
    });
    expect(result).toBeNull();
  });

  it('deletes a provider', async () => {
    const result = await service.deleteProvider(providerId);
    expect(result.affected).toBe(1);
    const found = await service.queryProviderById(providerId);
    expect(found).toBeNull();
  });
});
