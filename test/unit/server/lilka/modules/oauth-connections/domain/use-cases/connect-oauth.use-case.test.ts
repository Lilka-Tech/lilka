import { describe, expect, it, mock } from 'bun:test';
import { ConnectOAuthUseCase } from '@/server/lilka/oauth-connections/domain/use-cases/connect-oauth.use-case';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('ConnectOAuthUseCase', () => {
  it('initiate throws for unsupported provider', async () => {
    const useCase = new ConnectOAuthUseCase(createPinoLoggerMock() as any, { initiateFlow: mock() } as any, {} as any, {} as any);

    await expect(useCase.initiate('unsupported-provider')).rejects.toThrow('OAuth not supported for provider');
  });

  it('initiate delegates to flowService for supported provider', async () => {
    const initiateFlow = mock(() => Promise.resolve({ authUrl: 'https://auth.example.com' }));
    const useCase = new ConnectOAuthUseCase(createPinoLoggerMock() as any, { initiateFlow } as any, {} as any, {} as any);

    const result = await useCase.initiate('openai');
    expect(result).toEqual({ authUrl: 'https://auth.example.com' });
    expect(initiateFlow).toHaveBeenCalledWith('openai');
  });
});
