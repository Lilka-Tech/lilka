import { describe, expect, it, mock } from 'bun:test';
import { OAuthConnectionRouter } from '@/server/lilka/oauth-connections/inbound/routers/oauth-connection.router';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('OAuthConnectionRouter', () => {
  it('oauthSupportedProviders returns only LLM subscription providers', async () => {
    const router = new OAuthConnectionRouter(createPinoLoggerMock() as any, {} as any, {} as any, {} as any, {} as any);

    const result = await router.oauthSupportedProviders();
    expect(result).toEqual([
      { name: 'openai', displayName: 'OpenAI (assinatura ChatGPT)', supportsMultipleAccounts: true },
      { name: 'github-copilot', displayName: 'GitHub Copilot (assinatura)', supportsMultipleAccounts: false },
    ]);
  });

  it('disconnectOAuth delegates to DisconnectOAuthUseCase', async () => {
    const executeMock = mock(() => Promise.resolve());
    const router = new OAuthConnectionRouter(createPinoLoggerMock() as any, {} as any, { execute: executeMock } as any, {} as any, {} as any);

    const result = await router.disconnectOAuth('conn-id');
    expect(executeMock).toHaveBeenCalledWith('conn-id');
    expect(result).toEqual({ success: true });
  });
});
