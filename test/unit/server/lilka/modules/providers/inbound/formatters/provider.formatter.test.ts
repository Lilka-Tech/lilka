import { describe, expect, it } from 'bun:test';
import { ProviderFormatter } from '@/server/lilka/providers/inbound/formatters/provider.formatter';

describe('ProviderFormatter', () => {
  it('formats providers without leaking apiKey or auth field values', () => {
    const formatter = new ProviderFormatter();

    const result = formatter.toProviderResponse({
      id: '19b55104-414f-47ac-8223-f44c59fefab3',
      name: 'custom',
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'sk-secret',
      authFields: [{ target: 'header', name: 'Authorization', value: 'Bearer secret', prefix: 'Bearer ' }],
    } as any);

    expect(result).toEqual({
      id: '19b55104-414f-47ac-8223-f44c59fefab3',
      name: 'custom',
      baseUrl: 'https://api.example.com/v1',
      hasApiKey: true,
      authFields: [{ target: 'header', name: 'Authorization', prefix: 'Bearer ', configured: true }],
    });
    expect('apiKey' in result).toBe(false);
    const authField = result.authFields?.[0];
    expect(authField).toBeDefined();
    expect('value' in (authField as object)).toBe(false);
  });

  it('marks missing credentials as not configured', () => {
    const formatter = new ProviderFormatter();

    const result = formatter.toProviderResponse({
      id: '19b55104-414f-47ac-8223-f44c59fefab3',
      name: 'custom',
      baseUrl: 'https://api.example.com/v1',
      apiKey: '',
      authFields: [{ target: 'query', name: 'api_key', value: '', prefix: undefined }],
    } as any);

    expect(result.hasApiKey).toBe(false);
    expect(result.authFields).toEqual([{ target: 'query', name: 'api_key', prefix: null, configured: false }]);
  });
});
