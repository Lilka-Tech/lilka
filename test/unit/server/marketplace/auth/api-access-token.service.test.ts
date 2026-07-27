import { beforeEach, describe, expect, it } from 'bun:test';
import { SignJWT } from 'jose';
import { ApiAccessTokenService } from '@/server/api/auth/domain/services/api-access-token.service';

const logger = {
  warn: () => undefined,
} as any;

describe('ApiAccessTokenService', () => {
  beforeEach(() => {
    process.env.API_JWT_SECRET = 'unit-test-secret-with-enough-length';
    process.env.API_ACCESS_TOKEN_TTL = '15m';
  });

  it('signs and verifies access tokens', async () => {
    const service = new ApiAccessTokenService(logger);
    const token = await service.signAccessToken({
      sub: 'google-user-1',
      name: 'User',
      email: 'user@example.com',
      picture: 'https://example.com/avatar.png',
    });

    await expect(service.verifyAccessToken(token)).resolves.toEqual({
      sub: 'google-user-1',
      name: 'User',
      email: 'user@example.com',
      picture: 'https://example.com/avatar.png',
    });
  });

  it('rejects tokens with the wrong type claim', async () => {
    const secret = new TextEncoder().encode(process.env.API_JWT_SECRET);
    const token = await new SignJWT({ name: 'User', email: 'user@example.com', typ: 'refresh' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('google-user-1')
      .setIssuer('lilka-api')
      .setAudience('lilka-client')
      .setIssuedAt()
      .setExpirationTime('15m')
      .sign(secret);

    const service = new ApiAccessTokenService(logger);
    await expect(service.verifyAccessToken(token)).rejects.toThrow('Invalid access token type');
  });
});
