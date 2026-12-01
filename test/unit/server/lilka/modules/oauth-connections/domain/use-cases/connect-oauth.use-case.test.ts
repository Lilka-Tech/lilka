import { describe, expect, it, mock } from 'bun:test';
import { ConnectOAuthUseCase } from '@/server/lilka/oauth-connections/domain/use-cases/connect-oauth.use-case';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('ConnectOAuthUseCase', () => {
  it('initiate throws for unsupported provider', async () => {
    const useCase = new ConnectOAuthUseCase(createPinoLoggerMock() as any, { initiateFlow: mock() } as any, {} as any, {} as any, {} as any);

    await expect(useCase.initiate('unsupported-provider')).rejects.toThrow('OAuth not supported for provider');
  });

  it('initiate delegates to flowService for supported provider', async () => {
    const initiateFlow = mock(() =>
      Promise.resolve({
        authUrl: 'https://auth.example.com',
        externalBrowserOpened: false,
      }),
    );
    const useCase = new ConnectOAuthUseCase(
      createPinoLoggerMock() as any,
      { initiateFlow } as any,
      { findByProvider: async () => null } as any,
      {} as any,
      {} as any,
    );

    const result = await useCase.initiate('openai');
    expect(result).toEqual({
      authUrl: 'https://auth.example.com',
      externalBrowserOpened: false,
    });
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
    const repository = {
      findByProvider: mock(() => Promise.resolve(null)),
      promote: create,
    };
    const useCase = new ConnectOAuthUseCase(createPinoLoggerMock() as any, {} as any, repository as any, {} as any, runtime as any);

    expect(await useCase.initiate('github-copilot')).toEqual({
      authUrl: null,
      externalBrowserOpened: true,
    });
    expect(await useCase.completeFlow('github-copilot')).toEqual({
      models: [{ id: 'gpt-5', name: 'GPT-5' }],
    });
    expect(create).toHaveBeenCalledWith(
      {
        providerName: 'github-copilot-account',
        credentialSource: 'official_local_runtime',
        userName: 'octocat',
      },
      null,
    );
  });
});

it('keeps an existing OAuth connection when candidate validation fails', async () => {
  const promote = mock();
  const repo = {
    findByProvider: async () => ({
      id: 'old',
      updatedAt: new Date(),
      accessToken: 'original',
    }),
    promote,
  };
  const flow = {
    initiateFlow: async () => ({}),
    waitForCallback: async () => ({
      accessToken: 'candidate',
      refreshToken: 'new',
    }),
  };
  const discovery = {
    validateCandidate: async () => {
      throw new Error('Candidate rejected');
    },
  };
  const useCase = new ConnectOAuthUseCase(createPinoLoggerMock() as any, flow as any, repo as any, discovery as any, {} as any);
  await useCase.initiate('openai');
  await expect(useCase.completeFlow('openai')).rejects.toThrow('Candidate rejected');
  expect(promote).not.toHaveBeenCalled();
});
it('does not promote an OAuth callback superseded during validation', async () => {
  let release!: () => void;
  const promote = mock();
  const useCase = new ConnectOAuthUseCase(
    createPinoLoggerMock() as any,
    {
      initiateFlow: async () => ({ authUrl: '', externalBrowserOpened: false }),
      waitForCallback: async () => ({
        accessToken: 'candidate',
        refreshToken: 'new',
      }),
    } as any,
    { findByProvider: async () => null, promote } as any,
    {
      validateCandidate: () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    } as any,
    {} as any,
  );
  await useCase.initiate('openai');
  const first = useCase.completeFlow('openai');
  await new Promise((resolve) => setTimeout(resolve, 0));
  await useCase.initiate('openai');
  release();
  await expect(first).rejects.toThrow('superseded');
  expect(promote).not.toHaveBeenCalled();
});

it('captures replacement revision at initiation and cancellation prevents promotion after validation', async () => {
  const previous = { id: 'old', updatedAt: new Date(1000) };
  let current = previous,
    release!: () => void;
  const promote = mock(async (_: unknown, expected: unknown) => {
    expect(expected).toEqual(previous);
    throw new Error('changed');
  });
  const flow = {
    initiateFlow: async () => ({ authUrl: '', externalBrowserOpened: false }),
    cancelFlow: mock(),
    waitForCallback: async () => ({
      accessToken: 'candidate',
      refreshToken: 'candidate-refresh',
    }),
  };
  const discovery = {
    validateCandidate: async () => [{ id: 'qa-model', name: 'QA' }],
  };
  const useCase = new ConnectOAuthUseCase(
    createPinoLoggerMock() as any,
    flow as any,
    { findByProvider: async () => current, promote } as any,
    discovery as any,
    {} as any,
  );
  await useCase.initiate('openai');
  current = { id: 'new', updatedAt: new Date(2000) };
  await expect(useCase.completeFlow('openai')).rejects.toThrow('changed');
  await useCase.initiate('openai');
  discovery.validateCandidate = () =>
    new Promise((resolve) => {
      release = () => resolve([{ id: 'qa-model', name: 'QA' }]);
    });
  const pending = useCase.completeFlow('openai');
  await Bun.sleep(0);
  useCase.cancel('openai');
  release();
  await expect(pending).rejects.toThrow('superseded');
  expect(promote).toHaveBeenCalledTimes(1);
  expect(flow.cancelFlow).toHaveBeenCalledWith('openai');
  await expect(useCase.completeFlow('openai')).rejects.toThrow('No pending');
});
