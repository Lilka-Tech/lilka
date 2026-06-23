import { describe, expect, it, mock } from 'bun:test';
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
});
