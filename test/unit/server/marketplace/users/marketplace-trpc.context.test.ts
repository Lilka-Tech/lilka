import { afterEach, beforeAll, beforeEach, describe, expect, it, mock } from 'bun:test';
import { UnauthorizedException } from '@nestjs/common';
import { AppEnv } from '@/server/shared/enums/system/app-env.enum';

const verifyAccessTokenMock = mock(async (token: string) => {
  if (token === 'invalid.jwt.token') {
    throw new UnauthorizedException('Invalid bearer token');
  }
  if (token === 'wrong-audience') {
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

const ORIGINAL_ENV = {
  API_DEV_AUTH: process.env.API_DEV_AUTH,
  API_JWT_SECRET: process.env.API_JWT_SECRET,
  NODE_ENV: process.env.NODE_ENV,
};

function restoreEnv() {
  for (const [key, value] of Object.entries(ORIGINAL_ENV)) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
}

function buildContext() {
  const logger = {
    error: () => undefined,
    info: () => undefined,
    warn: () => undefined,
  };

  return {
    context: new MarketplaceTrpcContext(logger as any, {
      verifyAccessToken: verifyAccessTokenMock,
    }),
  };
}

function createOptions(authHeader?: string) {
  return {
    req: {
      headers: authHeader ? { authorization: authHeader } : {},
    },
  } as any;
}

beforeEach(() => {
  restoreEnv();
  process.env.NODE_ENV = 'test';
  delete process.env.API_DEV_AUTH;
  delete process.env.API_JWT_SECRET;
  verifyAccessTokenMock.mockClear();
});

afterEach(() => {
  restoreEnv();
});

describe('MarketplaceTrpcContext', () => {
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
