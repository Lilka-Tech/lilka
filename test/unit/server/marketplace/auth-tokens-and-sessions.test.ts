import { afterEach, beforeAll, beforeEach, describe, expect, it, mock } from 'bun:test';
import { UnauthorizedException } from '@nestjs/common';
import { SignJWT } from 'jose';
import { ApiAccessTokenService } from '@/server/api/auth/domain/services/api-access-token.service';
import { RefreshAuthSessionUseCase } from '@/server/api/auth/domain/use-cases/refresh-auth-session.use-case';
import { SignInWithGoogleUseCase } from '@/server/api/auth/domain/use-cases/sign-in-with-google.use-case';
import { AppEnv } from '@/server/shared/enums/system/app-env.enum';
import { createPinoLoggerMock } from '../../../utils/logger.mock';

const originalEnv = {
  API_DEV_AUTH: process.env.API_DEV_AUTH,
  API_JWT_SECRET: process.env.API_JWT_SECRET,
  API_ACCESS_TOKEN_TTL: process.env.API_ACCESS_TOKEN_TTL,
  API_REFRESH_TOKEN_TTL_DAYS: process.env.API_REFRESH_TOKEN_TTL_DAYS,
  NODE_ENV: process.env.NODE_ENV,
};

function restoreEnv() {
  for (const [key, value] of Object.entries(originalEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

describe('ApiAccessTokenService', () => {
  beforeEach(() => {
    restoreEnv();
    process.env.API_JWT_SECRET = 'unit-test-secret-with-enough-length';
    process.env.API_ACCESS_TOKEN_TTL = '15m';
  });

  afterEach(restoreEnv);

  it('signs and verifies access tokens', async () => {
    const service = new ApiAccessTokenService(createPinoLoggerMock() as any);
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

    const service = new ApiAccessTokenService(createPinoLoggerMock() as any);
    await expect(service.verifyAccessToken(token)).rejects.toThrow('Invalid access token type');
  });
});

describe('Auth session use-cases', () => {
  afterEach(restoreEnv);

  it('issues API session after Google sign-in', async () => {
    process.env.API_JWT_SECRET = 'unit-test-secret-with-enough-length';
    process.env.API_ACCESS_TOKEN_TTL = '15m';
    process.env.API_REFRESH_TOKEN_TTL_DAYS = '7';
    const logger = createPinoLoggerMock() as any;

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
      { createSession: async () => ({ id: 'session-1' }) } as any,
      { execute: async () => ({ id: 'user-1', externalIdentity: 'google-user-1' }) } as any,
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
    const logger = createPinoLoggerMock() as any;

    const sessions = {
      revoked: [] as string[],
      created: [] as string[],
      consumeActiveByTokenHash: async () => {
        sessions.revoked.push('session-1');
        return {
          id: 'session-1',
          userId: 'user-1',
          user: { externalIdentity: 'google-user-1', displayName: 'User', email: 'user@example.com', avatarUrl: null },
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

describe('MarketplaceTrpcContext', () => {
  const verifyAccessTokenMock = mock(async (token: string) => {
    if (token === 'invalid.jwt.token' || token === 'wrong-audience') {
      throw new UnauthorizedException('Invalid bearer token');
    }
    return {
      sub: 'google-user-1',
      name: 'Google User',
      email: 'user@example.com',
      picture: 'https://example.com/avatar.png',
    };
  });

  let MarketplaceTrpcContext: any;

  beforeAll(async () => {
    ({ MarketplaceTrpcContext } = require('@/server/api/users/inbound/middlewares/marketplace-trpc.context'));
  });

  beforeEach(() => {
    restoreEnv();
    process.env.NODE_ENV = 'test';
    delete process.env.API_DEV_AUTH;
    delete process.env.API_JWT_SECRET;
    verifyAccessTokenMock.mockClear();
  });

  afterEach(restoreEnv);

  function buildContext() {
    return {
      context: new MarketplaceTrpcContext(createPinoLoggerMock() as any, { verifyAccessToken: verifyAccessTokenMock }),
    };
  }

  function createOptions(authHeader?: string) {
    return { req: { headers: authHeader ? { authorization: authHeader } : {} } } as any;
  }

  it('does not create a dev user without explicit API_DEV_AUTH', async () => {
    const { context } = buildContext();
    const result = await context.create(createOptions());
    expect(result.userId).toBeNull();
    expect(result.externalIdentity).toBeNull();
  });

  it('attaches the local dev principal when API_DEV_AUTH is explicitly enabled', async () => {
    process.env.API_DEV_AUTH = 'true';
    const { context } = buildContext();
    const result = await context.create(createOptions());
    expect(result.userId).toBeNull();
    expect(result.externalIdentity).toBe('dev|local-dev-user');
  });

  it('requires API_JWT_SECRET outside local development and tests', () => {
    process.env.NODE_ENV = AppEnv.STG;
    expect(() => buildContext()).toThrow('API_JWT_SECRET is required outside local development and tests.');
  });

  it('verifies bearer tokens with the configured API access token service', async () => {
    process.env.API_JWT_SECRET = 'test-secret';
    const { context } = buildContext();
    const result = await context.create(createOptions('Bearer valid-token'));
    expect(result.userId).toBeNull();
    expect(result.externalIdentity).toBe('google-user-1');
    expect(verifyAccessTokenMock).toHaveBeenCalledWith('valid-token');
  });

  it('ignores bearer tokens when API JWT auth is not configured locally', async () => {
    const { context } = buildContext();
    const result = await context.create(createOptions('Bearer local-token'));
    expect(result.userId).toBeNull();
    expect(result.externalIdentity).toBeNull();
    expect(verifyAccessTokenMock).not.toHaveBeenCalled();
  });

  it('treats invalid bearer tokens as anonymous instead of failing the request', async () => {
    process.env.API_JWT_SECRET = 'test-secret';
    const { context } = buildContext();
    const result = await context.create(createOptions('Bearer invalid.jwt.token'));
    expect(result.externalIdentity).toBeNull();
    expect(verifyAccessTokenMock).toHaveBeenCalledWith('invalid.jwt.token');
  });

  it('rejects API_DEV_AUTH outside local development and tests', () => {
    process.env.NODE_ENV = AppEnv.STG;
    process.env.API_DEV_AUTH = 'true';
    expect(() => buildContext()).toThrow('API_DEV_AUTH is only allowed for local development and tests.');
  });
});
