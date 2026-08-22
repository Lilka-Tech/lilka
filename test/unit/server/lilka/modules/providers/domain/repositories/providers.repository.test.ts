import { describe, expect, it } from 'bun:test';
import { ProvidersRepositoryAdapter } from '@/server/lilka/providers/outbound/adapters/providers.repository.adapter';
import { AuthFieldTarget } from '@/server/shared/enums/auth/auth-field-target.enum';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('ProvidersRepositoryAdapter', () => {
  it('sanitizes provider secrets from create and update input logs', async () => {
    const logger = createPinoLoggerMock();
    const repo = {
      create: (data: unknown) => data,
      save: async (entity: unknown) => ({ id: 'p-1', ...(entity as object) }),
      update: async () => {},
    };
    const repository = new ProvidersRepositoryAdapter(logger as any, repo as any);

    await repository.create({
      name: 'OpenAI',
      baseUrl: 'https://api.openai.com',
      apiKey: 'sk-create-secret',
      authFields: [
        { target: AuthFieldTarget.HEADER, name: 'Authorization', value: 'Bearer create-secret' },
        { target: AuthFieldTarget.QUERY, name: 'token', value: 'query-create-secret' },
      ],
      password: 'extra-create-secret',
    } as any);
    await repository.update('p-1', {
      apiKey: 'sk-update-secret',
      authFields: [{ target: AuthFieldTarget.HEADER, name: 'x-api-key', value: 'header-update-secret' }],
      accessToken: 'extra-update-secret',
    } as any);

    const logged = (logger.debug.mock.calls as unknown[][]).map(([message]) => String(message)).join('\n');
    expect(logged).toContain('"id":"p-1"');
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
