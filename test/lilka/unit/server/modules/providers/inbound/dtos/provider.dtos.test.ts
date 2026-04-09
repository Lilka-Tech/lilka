import { describe, expect, it } from 'bun:test';
import { CreateProviderSchema } from '@/server/modules/lilka/providers/inbound/dtos/provider.dtos';

describe('Provider DTOs', () => {
  it('validates CreateProviderSchema', () => {
    const result = CreateProviderSchema.safeParse({
      name: 'OpenAI',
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
