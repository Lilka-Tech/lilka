import { describe, expect, it } from 'bun:test';
import { ProviderRouter } from '@/server/modules/lilka/providers/inbound/routers/provider.router';

describe('ProviderRouter', () => {
  it('delegates queryProviders to service', async () => {
    const providers = [{ id: '1', name: 'OpenAI' }] as any[];

    const router = new ProviderRouter({
      queryProviders: async () => providers,
    } as any);

    const result = await router.queryProviders();
    expect(result).toEqual(providers);
  });
});
