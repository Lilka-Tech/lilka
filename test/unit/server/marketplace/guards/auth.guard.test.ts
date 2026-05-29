import { describe, expect, it } from 'bun:test';
import { AuthGuard } from '@/server/shared/middlewares/auth.guard';

function mockContext(authHeader?: string) {
  return {
    switchToHttp: () => ({
      getRequest: () => ({
        headers: authHeader ? { authorization: authHeader } : {},
      }),
    }),
  } as any;
}

describe('AuthGuard', () => {
  const guard = new AuthGuard({
    authIssuer: 'https://test.auth0.com/',
    authJwksUrl: new URL('https://test.auth0.com/.well-known/jwks.json'),
  } as any);

  it('rejects request with no Authorization header', async () => {
    const ctx = mockContext();
    await expect(guard.canActivate(ctx)).rejects.toThrow('Invalid token');
  });

  it('rejects request with malformed Authorization header', async () => {
    const ctx = mockContext('NotBearer token');
    await expect(guard.canActivate(ctx)).rejects.toThrow('Invalid token');
  });

  it('rejects request with invalid JWT', async () => {
    const ctx = mockContext('Bearer invalid.jwt.token');
    await expect(guard.canActivate(ctx)).rejects.toThrow();
  });

  it('has canActivate method', () => {
    expect(typeof guard.canActivate).toBe('function');
  });
});
