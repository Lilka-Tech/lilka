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

  it('discovers Hugging Face router + Hub multimodal models and enriches pipelineTag and modalities', async () => {
    const logger = createLoggerMock();
    const syncedNames: string[] = [];
    const updatedModels: Array<{ id: string; patch: Record<string, unknown> }> = [];
    const httpPort = {
      get: async (options: { url: string; query?: Record<string, string> }) => {
        if (options.url === 'https://router.huggingface.co/v1/models') {
          return [
            {
              statusCode: 200,
              body: {
                data: [
                  {
                    id: 'Qwen/Qwen2.5-VL-7B-Instruct',
                    architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] },
                  },
                ],
              },
            },
            null,
          ];
        }
        if (options.url.endsWith('/models') && options.query?.pipeline_tag === 'text-to-image') {
          return [{ statusCode: 200, body: [{ id: 'black-forest-labs/FLUX.1-schnell', pipeline_tag: 'text-to-image' }] }, null];
        }
        if (options.url.endsWith('/models') && options.query?.pipeline_tag === 'text-to-audio') {
          return [{ statusCode: 200, body: [{ id: 'facebook/musicgen-small', pipeline_tag: 'text-to-audio' }] }, null];
        }
        return [{ statusCode: 200, body: [] }, null];
      },
    };
    const syncProviderModelsUseCase = {
      execute: async (_providerId: string, names: string[]) => {
        syncedNames.push(...names);
        return { created: names.length, removed: 0, deduplicated: 0 };
      },
    };
    const modelsRepository = {
      findByProvider: async () => [
        { id: 'm-vlm', name: 'Qwen/Qwen2.5-VL-7B-Instruct', interactionKind: 'generative', inputModalities: ['text'], outputModalities: ['text'] },
        { id: 'm-flux', name: 'black-forest-labs/FLUX.1-schnell', interactionKind: 'media', inputModalities: ['text'], outputModalities: ['image'] },
        { id: 'm-music', name: 'facebook/musicgen-small', interactionKind: 'media', inputModalities: ['text'], outputModalities: ['audio'] },
      ],
      update: async (id: string, patch: Record<string, unknown>) => {
        updatedModels.push({ id, patch });
      },
    };

    const seed = new ModelsSeed(logger as any, httpPort as any, syncProviderModelsUseCase as any, modelsRepository as any);
    const [, error] = await seed.seedModels('hf-provider', {
      name: ProviderName.HUGGINGFACE,
      baseUrl: 'https://api-inference.huggingface.co',
    });

    expect(error).toBeNull();
    expect(syncedNames).toContain('Qwen/Qwen2.5-VL-7B-Instruct');
    expect(syncedNames).toContain('black-forest-labs/FLUX.1-schnell');
    expect(syncedNames).toContain('facebook/musicgen-small');
    expect(updatedModels.find((u) => u.id === 'm-vlm')?.patch).toMatchObject({ inputModalities: ['text', 'image'], outputModalities: ['text'] });
    expect(updatedModels.find((u) => u.id === 'm-flux')?.patch).toMatchObject({ pipelineTag: 'text-to-image', interactionKind: 'media' });
    expect(updatedModels.find((u) => u.id === 'm-music')?.patch).toMatchObject({ pipelineTag: 'text-to-audio', interactionKind: 'media' });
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

it('omits Authorization header when fetching OpenCode Zen public catalog and discovers zero-cost models', async () => {
  const logger = { info() {}, warn() {}, debug() {}, error() {} } as any;
  const seenRequests: Array<{ url: string; headers?: Record<string, string>; query?: Record<string, string> }> = [];
  const syncedNames: string[] = [];
  const httpPort = {
    get: async (options: { url: string; headers?: Record<string, string>; query?: Record<string, string> }) => {
      seenRequests.push(options);
      const hasAuth = Boolean(options.headers?.Authorization || options.headers?.authorization);
      if (hasAuth) {
        return [{ statusCode: 200, body: { object: 'list', data: [] } }, null];
      }
      return [
        {
          statusCode: 200,
          body: {
            object: 'list',
            data: [
              { id: 'big-pickle', cost: { text: { input: { price: 0 }, output: { price: 0 } } }, capabilities: { tools: { supported: true } } },
              { id: 'paid-model', cost: { text: { input: { price: 1 }, output: { price: 2 } } }, capabilities: { tools: { supported: true } } },
            ],
          },
        },
        null,
      ];
    },
  };
  const syncUseCase = {
    execute: async (_providerId: string, names: string[]) => {
      syncedNames.push(...names);
      return { created: names.length, removed: 0, deduplicated: 0 };
    },
  };
  const seed = new ModelsSeed(logger, httpPort as any, syncUseCase as any, { findByProvider: async () => [] } as any);
  const config = { name: ProviderName.OPENCODE_ZEN, baseUrl: 'https://opencode.ai/inference/openai/v1' };

  const testResult = await seed.testProviderConnection(config, 'zen-secret-key');
  expect(testResult).toEqual({ ok: true, modelCount: 1 });

  await seed.seedModels('zen-provider', config, 'zen-secret-key');
  expect(syncedNames).toEqual(['big-pickle']);
  expect(seenRequests.every((req) => req.url === 'https://opencode.ai/zen/v1/models')).toBe(true);
  expect(seenRequests.every((req) => !req.headers?.Authorization && !req.headers?.authorization)).toBe(true);
});
