import { describe, expect, it } from 'bun:test';
import { OAuthTokenRefreshService } from '@/server/lilka/oauth-connections/domain/services/oauth-token-refresh.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('OAuthTokenRefreshService', () => {
  it('returns existing token if not expired', async () => {
    const repo = {} as any;
    const service = new OAuthTokenRefreshService(createPinoLoggerMock() as any, repo);

    const connection = {
      id: '1',
      providerName: 'openai-account',
      accessToken: 'valid-token',
      refreshToken: 'refresh',
      tokenExpiresAt: new Date(Date.now() + 300_000), // 5 min from now
    } as any;

    const token = await service.getValidToken(connection);
    expect(token).toBe('valid-token');
  });

  it('returns existing token when tokenExpiresAt is null', async () => {
    const repo = {} as any;
    const service = new OAuthTokenRefreshService(createPinoLoggerMock() as any, repo);

    const connection = {
      id: '1',
      providerName: 'openai-account',
      accessToken: 'valid-token',
      refreshToken: 'refresh',
      tokenExpiresAt: null,
    } as any;

    const token = await service.getValidToken(connection);
    expect(token).toBe('valid-token');
  });

  it('never attempts to read tokens managed by the official local runtime', async () => {
    const service = new OAuthTokenRefreshService(createPinoLoggerMock() as any, {} as any);
    await expect(service.getValidToken({ providerName: 'github-copilot-account', credentialSource: 'official_local_runtime' } as any)).rejects.toThrow(
      'managed by the official local runtime',
    );
  });
});

it('keeps the prior expired deadline when refresh does not provide an expiry', async () => {
  const { getOAuthConfig } = await import('@/server/lilka/oauth-connections/domain/config/oauth-providers.config');
  const config = getOAuthConfig('openai')!,
    old = config.tokenUrl;
  const issuer = Bun.serve({
    port: 0,
    fetch() {
      return Response.json({ access_token: 'synthetic-rotated', refresh_token: 'synthetic-refresh' });
    },
  });
  let candidate: any;
  try {
    config.tokenUrl = `http://127.0.0.1:${issuer.port}/token`;
    const service = new OAuthTokenRefreshService(
      createPinoLoggerMock() as any,
      {
        promote: async (data: any) => {
          candidate = data;
        },
      } as any,
    );
    expect(
      await service.getValidToken({
        id: 'qa',
        providerName: 'openai-account',
        accessToken: 'expired',
        refreshToken: 'old-refresh',
        tokenExpiresAt: new Date(0),
        updatedAt: new Date(1),
      } as any),
    ).toBe('synthetic-rotated');
    expect(candidate.tokenExpiresAt.getTime()).toBe(0);
  } finally {
    config.tokenUrl = old;
    issuer.stop(true);
  }
});
