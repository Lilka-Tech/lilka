import { describe, expect, it } from 'bun:test';
import { ProviderFormatter } from '@/server/lilka/providers/inbound/formatters/provider.formatter';
import { ProviderRouter } from '@/server/lilka/providers/inbound/routers/provider.router';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('ProviderRouter', () => {
  it('delegates queryProviders to service', async () => {
    const providers = [{ id: '1', name: 'OpenAI', baseUrl: 'https://x', apiKey: null }] as any[];

    const formatter = new ProviderFormatter();
    const router = new ProviderRouter(
      createPinoLoggerMock() as any,
      {
        queryProviders: async () => providers,
      } as any,
      formatter,
    );

    const result = await router.queryProviders();
    expect(result).toEqual(formatter.toProviderListResponse(providers));
  });
});
