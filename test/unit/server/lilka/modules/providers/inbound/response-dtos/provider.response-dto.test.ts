import { describe, expect, it } from 'bun:test';
import { ProviderResponseDto } from '@/server/lilka/providers/inbound/response-dtos/provider.response-dto';

describe('ProviderResponseDto', () => {
  it('validates the safe provider response shape', () => {
    const result = ProviderResponseDto.ProviderResponse.safeParse({
      id: '19b55104-414f-47ac-8223-f44c59fefab3',
      name: 'custom',
      baseUrl: 'https://api.example.com/v1',
      hasApiKey: true,
      authFields: [{ target: 'header', name: 'Authorization', prefix: 'Bearer ', configured: true }],
    });

    expect(result.success).toBe(true);
  });
});
