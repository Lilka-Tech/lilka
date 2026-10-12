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
