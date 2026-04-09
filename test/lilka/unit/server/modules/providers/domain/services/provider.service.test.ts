import { describe, expect, it } from 'bun:test';
import { ProviderService } from '@/server/modules/lilka/providers/domain/services/provider.service';

describe('ProviderService', () => {
  it('queries all providers', async () => {
    let capturedArgs: any;

    const service = new ProviderService(
      {
        find: async (args: any) => {
          capturedArgs = args;
          return [];
        },
        findOne: async () => null,
        create: (data: any) => data,
        save: async (data: any) => data,
        update: async () => {},
        delete: async () => ({ affected: 0 }),
      } as any,
      { seedModels: async () => {} } as any,
    );

    await service.queryProviders();
    expect(capturedArgs).toBeUndefined();
  });

  it('creates a provider', async () => {
    let createdData: any;

    const service = new ProviderService(
      {
        find: async () => [],
        findOne: async () => null,
        create: (data: any) => {
          createdData = data;
          return data;
        },
        save: async (data: any) => ({ ...data, id: 'p-1' }),
        update: async () => {},
        delete: async () => ({ affected: 0 }),
      } as any,
      { seedModels: async () => {} } as any,
    );

    await service.createProvider({ name: 'OpenAI', baseUrl: 'https://api.openai.com' } as any);
    expect(createdData.name).toBe('OpenAI');
  });
});
