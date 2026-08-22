import { describe, expect, it } from 'bun:test';
import { toProviderListResponse } from '@/server/lilka/providers/inbound/dtos/provider.dto';
import { ProviderRouter } from '@/server/lilka/providers/inbound/routers/provider.router';
import { AuthFieldTarget } from '@/server/shared/enums/auth/auth-field-target.enum';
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

    const router = new ProviderRouter(
      createPinoLoggerMock() as any,
      null as any,
      null as any,
      null as any,
      {
        execute: async () => providers,
      } as any,
      null as any,
      null as any,
      null as any,
      null as any,
      null as any,
    );

    const result = await router.queryProviders();
    expect(result).toEqual(toProviderListResponse(providers));
    expect('apiKey' in result[0]).toBe(false);
    expect('value' in (result[0].authFields?.[0] as object)).toBe(false);
  });

  it('sanitizes provider secrets from create and update input logs', async () => {
    const logger = createPinoLoggerMock();
    const router = new ProviderRouter(
      logger as any,
      {
        execute: async (data: any) => ({ ...data, id: '19b55104-414f-47ac-8223-f44c59fefab3' }),
      } as any,
      null as any,
      null as any,
      null as any,
      null as any,
      null as any,
      {
        execute: async (data: any) => ({ ...data, baseUrl: 'https://api.openai.com' }),
      } as any,
      null as any,
      null as any,
    );

    await router.createProvider({
      name: 'OpenAI',
      baseUrl: 'https://api.openai.com',
      apiKey: 'sk-create-secret',
      authFields: [
        { target: AuthFieldTarget.HEADER, name: 'Authorization', value: 'Bearer create-secret' },
        { target: AuthFieldTarget.QUERY, name: 'token', value: 'query-create-secret' },
      ],
      password: 'extra-create-secret',
    } as any);
    await router.updateProvider({
      id: '19b55104-414f-47ac-8223-f44c59fefab3',
      apiKey: 'sk-update-secret',
      authFields: [{ target: AuthFieldTarget.HEADER, name: 'x-api-key', value: 'header-update-secret' }],
      accessToken: 'extra-update-secret',
    } as any);

    const logged = (logger.debug.mock.calls as unknown[][]).map(([message]) => String(message)).join('\n');
    expect(logged).toContain('"id":"19b55104-414f-47ac-8223-f44c59fefab3"');
    expect(logged).toContain('"name":"OpenAI"');
    expect(logged).toContain('"hasApiKey":true');
    expect(logged).toContain('"authFieldsCount":2');
    expect(logged).toContain('"authFieldsCount":1');
    expect(logged).toContain(`"${AuthFieldTarget.HEADER}":1`);
    expect(logged).not.toContain('sk-create-secret');
    expect(logged).not.toContain('sk-update-secret');
    expect(logged).not.toContain('Bearer create-secret');
    expect(logged).not.toContain('query-create-secret');
    expect(logged).not.toContain('header-update-secret');
    expect(logged).not.toContain('extra-create-secret');
    expect(logged).not.toContain('extra-update-secret');
    expect(logged).not.toContain('Authorization');
    expect(logged).not.toContain('x-api-key');
  });
});
