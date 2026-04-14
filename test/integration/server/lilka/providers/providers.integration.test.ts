import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { ProviderService } from '@/server/lilka/providers/domain/services/provider.service';
import { ProviderName } from '@/server/shared/domain/enums/provider-name.enum';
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
      name: ProviderName.OPENAI,
      baseUrl: 'https://api.openai.com/v1',
    });
    expect(provider.id).toBeDefined();
    expect(provider.name).toBe(ProviderName.OPENAI);
    providerId = provider.id;
  });

  it('queries all providers', async () => {
    const all = await service.queryProviders();
    expect(all.length).toBeGreaterThanOrEqual(1);
  });

  it('queries provider by id', async () => {
    const found = await service.queryProviderById(providerId);
    expect(found).not.toBeNull();
    expect(found!.name).toBe(ProviderName.OPENAI);
  });

  it('updates a provider', async () => {
    const updated = await service.updateProvider({ id: providerId, name: ProviderName.ANTHROPIC });
    expect(updated).not.toBeNull();
    expect(updated!.name).toBe(ProviderName.ANTHROPIC);
  });

  it('returns null when updating non-existent provider', async () => {
    const result = await service.updateProvider({
      id: '00000000-0000-0000-0000-000000000000',
      name: ProviderName.GROQ,
    });
    expect(result).toBeNull();
  });

  it('deletes a provider', async () => {
    await service.deleteProvider(providerId);
    const found = await service.queryProviderById(providerId);
    expect(found).toBeNull();
  });
});
