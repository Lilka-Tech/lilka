import { describe, expect, it } from 'bun:test';
import { ModelsSeed } from '@/server/lilka/models/outbound/seed/models.seed';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';

describe('ModelsSeed', () => {
  function createLoggerMock() {
    return {
      debugMessages: [] as string[],
      warnMessages: [] as string[],
      info: () => {},
      error: () => {},
      debug(message: string) {
        this.debugMessages.push(message);
      },
      warn(message: string) {
        this.warnMessages.push(message);
      },
    };
  }

  it('treats unavailable local providers as debug-only optional state', async () => {
    const logger = createLoggerMock();
    let requestOptions: any = null;
    let syncCalled = false;
    const httpPort = {
      get: async (options: any) => {
        requestOptions = options;
        return [null, new Error('connect ECONNREFUSED 127.0.0.1:11434')];
      },
    };
    const syncProviderModelsUseCase = {
      execute: async () => {
        syncCalled = true;
      },
    };
    const seed = new ModelsSeed(logger as any, httpPort as any, syncProviderModelsUseCase as any);

    const [result, error] = await seed.seedModels('provider-id', {
      name: ProviderName.OLLAMA,
      baseUrl: 'http://localhost:11434/v1',
    });

    expect(error).toBeNull();
    expect(result).toBeUndefined();
    expect(syncCalled).toBe(false);
    expect(requestOptions.failureLogLevel).toBe('debug');
    expect(logger.warnMessages).toEqual([]);
    expect(logger.debugMessages).toEqual(['Failed to fetch from ollama API. Error: connect ECONNREFUSED 127.0.0.1:11434']);
  });

  it('keeps remote provider fetch failures visible as warnings', async () => {
    const logger = createLoggerMock();
    const httpPort = {
      get: async () => [null, new Error('unauthorized')],
    };
    const syncProviderModelsUseCase = {
      execute: async () => {},
    };
    const seed = new ModelsSeed(logger as any, httpPort as any, syncProviderModelsUseCase as any);

    await seed.seedModels('provider-id', {
      name: ProviderName.OPENAI,
      baseUrl: 'https://api.openai.com/v1',
    });

    expect(logger.warnMessages).toEqual(['Failed to fetch from openai API. Error: unauthorized']);
    expect(logger.debugMessages).toEqual([]);
  });
});
