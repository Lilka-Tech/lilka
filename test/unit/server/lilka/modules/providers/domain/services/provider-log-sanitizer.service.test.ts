import { describe, expect, it } from 'bun:test';
import { sanitizeProviderForLog } from '@/server/lilka/providers/domain/services/provider-log-sanitizer.service';
import { AuthFieldTarget } from '@/server/shared/enums/auth/auth-field-target.enum';

describe('sanitizeProviderForLog', () => {
  it('keeps provider observability metadata without secret values', () => {
    const sanitized = sanitizeProviderForLog({
      id: 'p-1',
      name: 'OpenAI',
      enabled: true,
      apiKey: 'sk-secret',
      authFields: [
        { target: AuthFieldTarget.HEADER, name: 'Authorization', value: 'Bearer secret' },
        { target: AuthFieldTarget.HEADER, name: 'x-api-key', value: 'header secret' },
        { target: AuthFieldTarget.QUERY, name: 'token', value: 'query secret' },
      ],
      accessToken: 'extra-secret',
    } as any);

    expect(sanitized).toEqual({
      id: 'p-1',
      name: 'OpenAI',
      enabled: true,
      hasApiKey: true,
      authFieldsCount: 3,
      authFieldTargets: {
        [AuthFieldTarget.HEADER]: 2,
        [AuthFieldTarget.QUERY]: 1,
      },
    });
    expect(JSON.stringify(sanitized)).not.toContain('sk-secret');
    expect(JSON.stringify(sanitized)).not.toContain('Bearer secret');
    expect(JSON.stringify(sanitized)).not.toContain('header secret');
    expect(JSON.stringify(sanitized)).not.toContain('query secret');
    expect(JSON.stringify(sanitized)).not.toContain('extra-secret');
    expect(JSON.stringify(sanitized)).not.toContain('Authorization');
    expect(JSON.stringify(sanitized)).not.toContain('x-api-key');
  });
});
