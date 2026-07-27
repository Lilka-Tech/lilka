import { describe, expect, it } from 'bun:test';
import { buildApiAuthSession, decodeJwtPayload, isAccessTokenExpired, isJwtExpired } from '@/client/lilka/features/account/api-auth-session';

function encodeBase64Url(value: string): string {
  return btoa(value).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function buildToken(payload: Record<string, unknown>): string {
  const header = encodeBase64Url(JSON.stringify({ alg: 'none', typ: 'JWT' }));
  const body = encodeBase64Url(JSON.stringify(payload));
  return `${header}.${body}.signature`;
}

describe('api-auth-session helpers', () => {
  it('decodes JWT payload claims', () => {
    const token = buildToken({ sub: '123', email: 'test@example.com', exp: Math.floor(Date.now() / 1000) + 3600 });
    expect(decodeJwtPayload(token)).toMatchObject({ sub: '123', email: 'test@example.com' });
  });

  it('detects expired JWT tokens', () => {
    const expiredToken = buildToken({ exp: Math.floor(Date.now() / 1000) - 60 });
    expect(isJwtExpired(expiredToken)).toBe(true);
  });

  it('builds and detects expired API auth sessions', () => {
    const session = buildApiAuthSession({
      accessToken: 'access',
      refreshToken: 'refresh',
      expiresIn: 60,
      refreshExpiresIn: 604800,
      user: { sub: '1', name: 'User', email: 'user@example.com', picture: null },
    });

    expect(session.refreshTokenExpiresAt).toBeGreaterThan(session.accessTokenExpiresAt);
    expect(isAccessTokenExpired({ ...session, accessTokenExpiresAt: Date.now() - 1000 })).toBe(true);
  });
});
