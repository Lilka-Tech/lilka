import { describe, expect, it } from 'bun:test';
import { CreateProviderSchema, toProviderResponse, UpdateProviderSchema } from '@/server/lilka/providers/inbound/dtos/provider.dto';

describe('Provider DTOs', () => {
  it('validates CreateProviderSchema', () => {
    const result = CreateProviderSchema.safeParse({
      name: 'openai',
      baseUrl: 'https://api.openai.com/v1',
    });
    expect(result.success).toBe(true);
  });

  it('rejects invalid URL', () => {
    const result = CreateProviderSchema.safeParse({
      name: 'Bad',
      baseUrl: 'not-a-url',
    });
    expect(result.success).toBe(false);
  });
});

const keyId = '00000000-0000-4000-8000-000000000001';
describe('Named provider credentials', () => {
  it('rejects duplicate identities and names', () => {
    for (const credentials of [
      [
        { id: keyId, name: 'A', apiKey: 'secret' },
        { id: keyId, name: 'B', apiKey: 'other' },
      ],
      [
        { id: keyId, name: 'A', apiKey: 'secret' },
        { id: '00000000-0000-4000-8000-000000000002', name: 'a', apiKey: 'other' },
      ],
    ])
      expect(UpdateProviderSchema.safeParse({ id: keyId, credentials }).success).toBe(false);
  });
  it('never includes secret values in the provider response', () => {
    const result = toProviderResponse({
      id: keyId,
      name: 'openai',
      baseUrl: 'https://example.com',
      apiKey: 'primary-secret',
      credentials: [{ id: keyId, name: 'Work', apiKey: 'additional-secret' }],
      configurationRequired: false,
      billingMode: 'unknown',
    } as any);
    expect(result.credentials).toEqual([{ id: keyId, name: 'Work', configured: true }]);
    expect(JSON.stringify(result)).not.toContain('primary-secret');
    expect(JSON.stringify(result)).not.toContain('additional-secret');
  });
});
