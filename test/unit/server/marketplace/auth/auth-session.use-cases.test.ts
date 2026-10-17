import { describe, expect, it } from 'bun:test';
import { ApiAccessTokenService } from '@/server/api/auth/domain/services/api-access-token.service';
import { RefreshAuthSessionUseCase } from '@/server/api/auth/domain/use-cases/refresh-auth-session.use-case';
import { SignInWithGoogleUseCase } from '@/server/api/auth/domain/use-cases/sign-in-with-google.use-case';

const logger = {
  info: () => undefined,
  warn: () => undefined,
  debug: () => undefined,
} as any;

describe('Auth session use-cases', () => {
  it('issues API session after Google sign-in', async () => {
    process.env.API_JWT_SECRET = 'unit-test-secret-with-enough-length';
    process.env.API_ACCESS_TOKEN_TTL = '15m';
    process.env.API_REFRESH_TOKEN_TTL_DAYS = '7';

    const useCase = new SignInWithGoogleUseCase(
      logger,
      {
        verify: async () => ({
          externalIdentity: 'google-user-1',
          displayName: 'User',
          email: 'user@example.com',
          avatarUrl: null,
        }),
      } as any,
      new ApiAccessTokenService(logger),
      {
        createSession: async () => ({ id: 'session-1' }),
      } as any,
      {
        execute: async () => ({
          id: 'user-1',
          externalIdentity: 'google-user-1',
        }),
      } as any,
    );

    const session = await useCase.execute('google-id-token');
    expect(session.accessToken).toBeString();
    expect(session.refreshToken).toBeString();
    expect(session.refreshExpiresIn).toBe(7 * 24 * 60 * 60);
    expect(session.user.email).toBe('user@example.com');
  });

  it('rotates refresh tokens when refreshing a session', async () => {
    process.env.API_JWT_SECRET = 'unit-test-secret-with-enough-length';
    process.env.API_ACCESS_TOKEN_TTL = '15m';
    process.env.API_REFRESH_TOKEN_TTL_DAYS = '7';

    const sessions = {
      revoked: [] as string[],
      created: [] as string[],
      consumeActiveByTokenHash: async () => {
        sessions.revoked.push('session-1');
        return {
          id: 'session-1',
          userId: 'user-1',
          user: {
            externalIdentity: 'google-user-1',
            displayName: 'User',
            email: 'user@example.com',
            avatarUrl: null,
          },
        };
      },
      revokeSession: async (id: string) => {
        sessions.revoked.push(id);
      },
      createSession: async () => {
        sessions.created.push('created');
        return { id: 'session-2' };
      },
    };

    const useCase = new RefreshAuthSessionUseCase(logger, sessions as any, new ApiAccessTokenService(logger));

    const session = await useCase.execute('refresh-token');
    expect(sessions.revoked).toEqual(['session-1']);
    expect(sessions.created).toEqual(['created']);
    expect(session.refreshToken).toBeString();
    expect(session.accessToken).toBeString();
  });
});
