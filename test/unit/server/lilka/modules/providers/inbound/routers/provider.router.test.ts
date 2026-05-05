import { describe, expect, it } from 'bun:test';
import { ProviderFormatter } from '@/server/lilka/providers/inbound/formatters/provider.formatter';
import { ProviderRouter } from '@/server/lilka/providers/inbound/routers/provider.router';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('ProviderRouter', () => {
  it('delegates queryProviders to service', async () => {
    const providers = [
      {
        id: '19b55104-414f-47ac-8223-f44c59fefab3',
        name: 'OpenAI',
        baseUrl: 'https://x',
        apiKey: 'sk-secret',
        authFields: [{ target: 'header', name: 'Authorization', value: 'Bearer secret' }],
      },
    ] as any[];

    const formatter = new ProviderFormatter();
    const router = new ProviderRouter(
      createPinoLoggerMock() as any,
      formatter,
      null as any,
      null as any,
      null as any,
      {
        execute: async () => providers,
      } as any,
      null as any,
      null as any,
    );

    const result = await router.queryProviders();
    expect(result).toEqual(formatter.toProviderListResponse(providers));
    expect('apiKey' in result[0]).toBe(false);
    expect('value' in (result[0].authFields?.[0] as object)).toBe(false);
  });
});
