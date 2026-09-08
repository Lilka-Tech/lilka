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

it('distinguishes provider diagnostics without echoing secrets and keeps invalid responses from deleting model inventory', async () => {
  const logger = { info() {}, warn() {}, debug() {}, error() {} } as any;
  const secret = 'synthetic-secret-do-not-render';
  for (const [response, error, expected] of [
    [{ statusCode: 401, body: { message: secret } }, null, 'Autenticação recusada'],
    [{ statusCode: 403, body: { message: secret } }, null, 'Autenticação recusada'],
    [{ statusCode: 404, body: {} }, null, 'Endpoint de modelos não encontrado'],
    [{ statusCode: 503, body: {} }, null, 'HTTP 503'],
    [null, new Error('timeout ' + secret), 'Tempo limite'],
    [null, new Error('ECONNREFUSED ' + secret), 'Serviço indisponível'],
    [null, new SyntaxError('Unexpected token ' + secret), 'Resposta inválida'],
    [{ statusCode: 200, body: { unexpected: secret } }, null, 'Resposta inválida'],
  ] as const) {
    let synced = false;
    const seed = new ModelsSeed(
      logger,
      { get: async () => [response, error] } as any,
      {
        execute: async () => {
          synced = true;
        },
      } as any,
      {} as any,
    );
    const result = await seed.testProviderConnection({ name: ProviderName.OLLAMA, baseUrl: 'http://127.0.0.1/v1' }, secret);
    expect(result.ok).toBe(false);
    expect((result as { error: string }).error).toContain(expected);
    expect(JSON.stringify(result)).not.toContain(secret);
    await seed.seedModels('qa', { name: ProviderName.OLLAMA, baseUrl: 'http://127.0.0.1/v1' });
    expect(synced).toBe(false);
  }
});
