import { describe, expect, it } from 'bun:test';
import { ProviderService } from '@/server/lilka/providers/domain/services/provider.service';
import { ProviderName } from '@/server/shared/domain/enums/provider-name.enum';

describe('ProviderService', () => {
  it('queries all providers', async () => {
    const service = new ProviderService(
      {
        findAll: async () => [],
      } as any,
      { seedModels: async () => {} } as any,
    );

    const providers = await service.queryProviders();
    expect(providers).toEqual([]);
  });

  it('creates a provider', async () => {
    let createdData: any;

    const service = new ProviderService(
      {
        create: (data: any) => {
          createdData = data;
          return { ...data, id: 'p-1' };
        },
      } as any,
      { seedModels: async () => {} } as any,
    );

    await service.createProvider({ name: ProviderName.OPENAI, baseUrl: 'https://api.openai.com' });
    expect(createdData.name).toBe(ProviderName.OPENAI);
  });
});
