import { describe, expect, it, mock } from 'bun:test';
import { ConnectOAuthUseCase } from '@/server/lilka/oauth-connections/domain/use-cases/connect-oauth.use-case';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('ConnectOAuthUseCase', () => {
  it('initiate throws for unsupported provider', async () => {
    const useCase = new ConnectOAuthUseCase(createPinoLoggerMock() as any, { initiateFlow: mock() } as any, {} as any, {} as any, {} as any);

    await expect(useCase.initiate('unsupported-provider')).rejects.toThrow('OAuth not supported for provider');
  });

  it('initiate delegates to flowService for supported provider', async () => {
    const initiateFlow = mock(() => Promise.resolve({ authUrl: 'https://auth.example.com', externalBrowserOpened: false }));
    const useCase = new ConnectOAuthUseCase(createPinoLoggerMock() as any, { initiateFlow } as any, {} as any, {} as any, {} as any);

    const result = await useCase.initiate('openai');
    expect(result).toEqual({ authUrl: 'https://auth.example.com', externalBrowserOpened: false });
    expect(initiateFlow).toHaveBeenCalledWith('openai');
  });

  it('uses the official local runtime for GitHub Copilot without storing tokens', async () => {
    const create = mock(() => Promise.resolve({ userName: 'octocat' }));
    const runtime = {
      initiateLogin: mock(() => undefined),
      completeLogin: mock(() =>
        Promise.resolve({
          auth: { isAuthenticated: true, login: 'octocat' },
          models: [{ id: 'gpt-5', name: 'GPT-5' }],
        }),
      ),
    };
    const repository = { findByProvider: mock(() => Promise.resolve(null)), create };
    const useCase = new ConnectOAuthUseCase(createPinoLoggerMock() as any, {} as any, repository as any, {} as any, runtime as any);

    expect(await useCase.initiate('github-copilot')).toEqual({ authUrl: null, externalBrowserOpened: true });
    expect(await useCase.completeFlow('github-copilot')).toEqual({ models: [{ id: 'gpt-5', name: 'GPT-5' }] });
    expect(create).toHaveBeenCalledWith({
      providerName: 'github-copilot-account',
      credentialSource: 'official_local_runtime',
      userName: 'octocat',
    });
  });
});
