import { describe, expect, it } from 'bun:test';
import { OAuthConnectionEntity } from '@/server/lilka/oauth-connections/domain/entities/oauth-connection.entity';

describe('OAuthConnectionEntity', () => {
  it('can be instantiated with required fields', () => {
    const entity = new OAuthConnectionEntity();
    entity.id = 'uuid-1';
    entity.providerName = 'openai-account';
    entity.accessToken = 'enc-access';
    entity.refreshToken = 'enc-refresh';
    entity.credentialSource = 'encrypted_tokens';
    entity.status = 'connected';
    entity.createdAt = new Date();
    entity.updatedAt = new Date();

    expect(entity.providerName).toBe('openai-account');
    expect(entity.status).toBe('connected');
    expect(entity.idToken).toBeUndefined();
    expect(entity.accountId).toBeUndefined();
    expect(entity.credentialSource).toBe('encrypted_tokens');
  });
});
