import { afterEach, beforeAll, beforeEach, describe, expect, it, mock } from 'bun:test';
import { AppEnv } from '@/server/shared/enums/system/app-env.enum';

const jwtVerifyMock = mock(async (token: string) => {
  if (token === 'invalid.jwt.token') {
    throw new Error('Invalid token');
  }
  if (token === 'wrong-audience') {
    throw new Error('unexpected "aud" claim value');
  }
  return {
    payload: {
      sub: 'auth0|user-1',
      name: 'Auth0 User',
      email: 'user@example.com',
      picture: 'https://example.com/avatar.png',
    },
  };
});

const createRemoteJWKSetMock = mock(() => 'jwks');

mock.module('jose', () => ({
  createRemoteJWKSet: createRemoteJWKSetMock,
  jwtVerify: jwtVerifyMock,
}));

let MarketplaceTrpcContext: any;

beforeAll(async () => {
  ({ MarketplaceTrpcContext } = require('@/server/api/users/inbound/middlewares/marketplace-trpc.context'));
});

const ORIGINAL_ENV = {
  API_DEV_AUTH: process.env.API_DEV_AUTH,
  AUTH0_AUDIENCE: process.env.AUTH0_AUDIENCE,
  AUTH0_DOMAIN: process.env.AUTH0_DOMAIN,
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
    warn: () => undefined,
  };

  return {
    context: new MarketplaceTrpcContext(logger as any),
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
  delete process.env.AUTH0_AUDIENCE;
  delete process.env.AUTH0_DOMAIN;
  jwtVerifyMock.mockClear();
  createRemoteJWKSetMock.mockClear();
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

  it('requires AUTH0_DOMAIN outside local development and tests', () => {
    process.env.NODE_ENV = AppEnv.STG;

    expect(() => buildContext()).toThrow('AUTH0_DOMAIN is required outside local development and tests.');
  });

  it('requires AUTH0_AUDIENCE when Auth0 is configured', () => {
    process.env.AUTH0_DOMAIN = 'example.auth0.com';

    expect(() => buildContext()).toThrow('AUTH0_AUDIENCE is required when AUTH0_DOMAIN is configured.');
  });

  it('verifies bearer tokens with the configured Auth0 audience', async () => {
    process.env.AUTH0_DOMAIN = 'example.auth0.com';
    process.env.AUTH0_AUDIENCE = 'https://api.lilka.test';
    const { context } = buildContext();

    const result = await context.create(createOptions('Bearer valid-token'));

    expect(result.userId).toBeNull();
    expect(result.externalIdentity).toBe('auth0|user-1');
    expect(jwtVerifyMock).toHaveBeenCalledWith('valid-token', 'jwks', {
      issuer: 'https://example.auth0.com/',
      audience: 'https://api.lilka.test',
    });
  });

  it('ignores bearer tokens when Auth0 is not configured locally', async () => {
    const { context } = buildContext();

    const result = await context.create(createOptions('Bearer local-token'));

    expect(result.userId).toBeNull();
    expect(result.externalIdentity).toBeNull();
    expect(jwtVerifyMock).not.toHaveBeenCalled();
  });

  it('rejects bearer tokens when JWT audience verification fails', async () => {
    process.env.AUTH0_DOMAIN = 'example.auth0.com';
    process.env.AUTH0_AUDIENCE = 'https://api.lilka.test';
    const { context } = buildContext();

    await expect(context.create(createOptions('Bearer wrong-audience'))).rejects.toThrow('Invalid bearer token');

    expect(jwtVerifyMock).toHaveBeenCalledWith('wrong-audience', 'jwks', {
      issuer: 'https://example.auth0.com/',
      audience: 'https://api.lilka.test',
    });
  });

  it('rejects API_DEV_AUTH outside local development and tests', () => {
    process.env.NODE_ENV = AppEnv.STG;
    process.env.API_DEV_AUTH = 'true';

    expect(() => buildContext()).toThrow('API_DEV_AUTH is only allowed for local development and tests.');
  });

  it('rejects API_DEV_AUTH outside local development and tests even with Auth0 configured', () => {
    process.env.NODE_ENV = AppEnv.STG;
    process.env.API_DEV_AUTH = 'true';
    process.env.AUTH0_DOMAIN = 'example.auth0.com';
    process.env.AUTH0_AUDIENCE = 'https://api.lilka.test';

    expect(() => buildContext()).toThrow('API_DEV_AUTH is only allowed for local development and tests.');
  });
});
