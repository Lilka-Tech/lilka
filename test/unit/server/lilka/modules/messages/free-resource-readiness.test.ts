import { describe, expect, it, mock } from 'bun:test';
import { FreeResourceReadinessService } from '@/server/lilka/messages/domain/services/free-resource-readiness.service';

const agent = { lilkaFreeRouting: true, acpOptions: null } as never;
const provider = { id: 'free-acp', command: 'acp' };

describe('free resource readiness', () => {
  it('deduplicates probes, isolates them from real chats and caches a real response', async () => {
    const generateStream = mock(async function* () {
      yield { type: 'text-delta', text: 'OK' };
    });
    const service = new FreeResourceReadinessService({ generateStream } as never, {} as never);
    await Promise.all([service.checkAcp(agent, provider), service.checkAcp(agent, provider)]);
    await service.checkAcp(agent, provider);
    expect(generateStream).toHaveBeenCalledTimes(1);
    const params = generateStream.mock.calls[0]![0] as any;
    expect(params).toMatchObject({ nativePermissionPolicy: 'deny', autoApprove: false, history: [], skills: [], permittedMcps: [] });
    expect(params.workspaceCwd).toContain('lilka-acp-probe-');
    expect(params.conversationId).toBeUndefined();
    expect(service.reports()).toEqual([expect.objectContaining({ status: 'ready', quota: { status: 'unknown' } })]);
  });

  it('cools down quota failures without leaking vendor errors and retries after credential changes', async () => {
    const generateStream = mock(async function* () {
      if (Date.now()) throw new Error('429 quota exceeded secret-token');
      yield { type: 'text-delta', text: '' };
    });
    const service = new FreeResourceReadinessService({ generateStream } as never, {} as never);
    await expect(service.checkAcp(agent, provider)).rejects.toThrow('indisponível');
    await expect(service.checkAcp(agent, provider)).rejects.toThrow('indisponível');
    expect(generateStream).toHaveBeenCalledTimes(1);
    expect(service.available('acp', provider.id)).toBe(false);
    expect(JSON.stringify(service.reports())).not.toContain('secret-token');
    expect(service.reports()[0]?.reason).toBe('quota');
    generateStream.mockImplementation(async function* () {
      yield { type: 'text-delta', text: 'OK' };
    });
    await service.checkAcp(agent, { ...provider, envData: { API_KEY: 'changed' } });
    expect(generateStream).toHaveBeenCalledTimes(2);
    expect(service.available('acp', provider.id)).toBe(true);
  });

  it('does not interpret context usage or a successful empty prompt as inference readiness', async () => {
    const service = new FreeResourceReadinessService(
      {
        generateStream: async function* () {
          yield { type: 'context-usage', usedTokens: 10, contextWindow: 100 };
        },
      } as never,
      {} as never,
    );
    await expect(service.checkAcp(agent, provider)).rejects.toThrow('indisponível');
    expect(service.reports()[0]?.quota.status).toBe('unknown');
    expect(service.reports()[0]?.reason).toBe('connection');
  });

  it('classifies OpenCode Go monthly usage limit as quota instead of model-unavailable', async () => {
    const error = new Error(
      'ACP session/prompt failed: Internal error: OpenCode Go monthly usage limit reached. Switch to a free model, or turn on Extra Usage on the Go page in OpenCode Console to keep going.',
    );
    const service = new FreeResourceReadinessService(
      {
        // biome-ignore lint/correctness/useYield: fixture fails before yielding.
        generateStream: async function* () {
          throw error;
        },
      } as never,
      {} as never,
    );
    await expect(service.checkAcp(agent, provider)).rejects.toThrow('ACP indisponível (quota)');
    expect(service.reports()[0]?.reason).toBe('quota');

    const direct = new FreeResourceReadinessService({} as never, {} as never);
    direct.recordFailure('acp', provider.id, [provider, true, null], error);
    expect(direct.reports()[0]?.reason).toBe('quota');
  });
});

it('reads quota headers from a successful model response without equating tokens with credits', async () => {
  const { MockLanguageModelV3 } = await import('ai/test');
  const sdkModel = new MockLanguageModelV3({
    doGenerate: async () => ({
      content: [{ type: 'text', text: 'OK' }],
      finishReason: { unified: 'stop', raw: 'stop' },
      usage: { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } },
      warnings: [],
      response: { headers: { 'x-ratelimit-remaining-requests': '19', 'x-ratelimit-remaining-tokens': '1000', 'x-ratelimit-reset-requests': '1h' } },
    }),
  });
  const service = new FreeResourceReadinessService({} as never, { getModelInstanceAsync: async () => sdkModel } as never);
  const model = { id: 'm', name: 'free', provider: { name: 'groq', apiKey: 'secret', baseUrl: 'https://example.test' } } as never;
  const result = await service.checkModel(model);
  expect(result.status).toBe('ready');
  expect(result.quota).toMatchObject({ status: 'reported', requestsRemaining: 19, tokensRemaining: 1000, requestsReset: '1h' });
  expect(result.quota.remaining).toBeUndefined();
  expect(JSON.stringify(result)).not.toContain('secret');
});

it('preserves authoritative OpenRouter free quota and stops before inference when it is exhausted', async () => {
  const originalFetch = globalThis.fetch;
  const getModelInstanceAsync = mock(async () => {
    throw new Error('must not infer');
  });
  globalThis.fetch = mock(async () =>
    Response.json({ data: { limit_remaining: 2, limit: 5, usage: 3, free_model_daily_requests: { used: 50, limit: 50, remaining: 0 } } }),
  ) as never;
  try {
    const service = new FreeResourceReadinessService({} as never, { getModelInstanceAsync } as never);
    const result = await service.checkModel({
      id: 'or',
      name: 'openrouter/free',
      provider: { name: 'openrouter', apiKey: 'secret', baseUrl: 'https://openrouter.ai/api/v1' },
    } as never);
    expect(result.status).toBe('unavailable');
    expect(result.reason).toBe('quota');
    expect(result.quota).toMatchObject({ status: 'reported', remaining: 2, freeRequestsRemaining: 0, freeRequestsLimit: 50, freeRequestsUsed: 50 });
    expect(getModelInstanceAsync).not.toHaveBeenCalled();
  } finally {
    globalThis.fetch = originalFetch;
  }
});

it('records execution failures, normalizes ACP metadata and prefers the last successful backend', async () => {
  const service = new FreeResourceReadinessService({} as never, {} as never);
  const entity = { ...provider, name: 'Free ACP', lastTestStatus: 'ok', args: [], envData: {} };
  service.recordFailure('acp', provider.id, [entity, true, null], new Error('process exited secret-token'));
  expect(service.available('acp', provider.id, [provider, true, null])).toBe(false);
  expect(service.reports()[0]?.reason).toBe('connection');
  expect(JSON.stringify(service.reports())).not.toContain('secret-token');
  expect(service.available('acp', provider.id, [{ ...provider, command: 'changed' }, true, null])).toBe(true);
  service.recordSuccess('acp', provider.id, [provider, true, null]);
  expect(service.available('acp', provider.id, [entity, true, null])).toBe(true);
  expect(service.priority('acp', provider.id, [entity, true, null])).toBeLessThan(service.priority('model', 'unknown'));
  expect(service.priority('acp', provider.id, [{ ...provider, command: 'changed' }, true, null])).toBe(1);
});

it('restores the selected backend and cooldown after restart without persisting credentials', async () => {
  const { mkdtemp, readFile, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const directory = await mkdtemp(join(tmpdir(), 'lilka-free-state-'));
  const previous = process.env.LILKA_DATA_DIR;
  process.env.LILKA_DATA_DIR = directory;
  try {
    const service = new FreeResourceReadinessService({} as never, {} as never);
    await service.onModuleInit();
    const config = ['model', { apiKey: 'private-secret' }];
    service.recordFailure('model', 'failed', config, new Error('429 private-secret'));
    service.recordSuccess('model', 'selected', config);
    await service.onModuleDestroy();
    expect(await readFile(join(directory, 'free-resource-readiness.json'), 'utf8')).not.toContain('private-secret');
    const restored = new FreeResourceReadinessService({} as never, {} as never);
    await restored.onModuleInit();
    expect(restored.available('model', 'failed', config)).toBe(false);
    expect(restored.priority('model', 'selected', config)).toBeLessThan(0);
    expect(restored.available('model', 'failed', ['model', { apiKey: 'new-key' }])).toBe(true);
    await restored.onModuleDestroy();
  } finally {
    if (previous === undefined) delete process.env.LILKA_DATA_DIR;
    else process.env.LILKA_DATA_DIR = previous;
    await rm(directory, { recursive: true, force: true });
  }
});

it('discards OpenCode HTTP models restricted to the OpenCode client', () => {
  const service = new FreeResourceReadinessService({} as never, {} as never);
  const config = ['opencode-free', { name: 'opencode' }];
  service.recordFailure('model', 'opencode-free', config, new Error("FreeTierError: OpenCode's free tier can only be used from within OpenCode"));
  expect(service.available('model', 'opencode-free', config)).toBe(false);
  expect(service.reports()[0]?.reason).toBe('model-unavailable');
});

it('classifies an upstream FreeTier ACP restriction as model availability and provides compatible guidance', async () => {
  const error = new Error("ACP session/prompt failed: OpenCode's free tier can only be used from within OpenCode.");
  const service = new FreeResourceReadinessService(
    {
      // biome-ignore lint/correctness/useYield: fixture fails before yielding.
      generateStream: async function* () {
        throw error;
      },
    } as never,
    {} as never,
  );
  await expect(service.checkAcp(agent, provider)).rejects.toThrow('modelo gratuito não está disponível');
  expect(service.reports()[0]?.reason).toBe('model-unavailable');
  expect(service.available('acp', provider.id, [provider, true, null])).toBe(false);
  const direct = new FreeResourceReadinessService({} as never, {} as never);
  direct.recordFailure('acp', provider.id, [provider, true, null], error);
  expect(direct.reports()[0]?.reason).toBe('model-unavailable');
});
