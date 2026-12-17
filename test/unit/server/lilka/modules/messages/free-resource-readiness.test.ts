import { describe, expect, it, mock } from 'bun:test';
import { FreeResourceReadinessService } from '@/server/lilka/messages/domain/services/free-resource-readiness.service';

describe('free resource readiness (HTTP models only)', () => {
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
    const service = new FreeResourceReadinessService({ getModelInstanceAsync: async () => sdkModel } as never);
    const model = { id: 'm', name: 'free', provider: { name: 'groq', apiKey: 'secret', baseUrl: 'https://example.test' } } as never;
    const result = await service.checkModel(model);
    expect(result.status).toBe('ready');
    expect(result.kind).toBe('model');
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
      const service = new FreeResourceReadinessService({ getModelInstanceAsync } as never);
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

  it('records HTTP model failures without leaking vendor secrets and prefers the last successful model', () => {
    const service = new FreeResourceReadinessService({} as never);
    const config = ['groq-llama', { name: 'groq', apiKey: 'secret-token', baseUrl: 'https://api.groq.com/openai/v1' }];
    service.recordFailure('model', 'groq-id', config, new Error('429 quota exceeded secret-token'));
    expect(service.available('model', 'groq-id', config)).toBe(false);
    expect(service.reports()[0]?.reason).toBe('quota');
    expect(JSON.stringify(service.reports())).not.toContain('secret-token');

    const updatedConfig = ['groq-llama', { name: 'groq', apiKey: 'new-token', baseUrl: 'https://api.groq.com/openai/v1' }];
    expect(service.available('model', 'groq-id', updatedConfig)).toBe(true);

    service.recordSuccess('model', 'groq-id', updatedConfig);
    expect(service.available('model', 'groq-id', updatedConfig)).toBe(true);
    expect(service.priority('model', 'groq-id', updatedConfig)).toBeLessThan(service.priority('model', 'unknown'));
    expect(service.priority('model', 'groq-id', config)).toBe(1);
  });

  it('restores the selected model and cooldown after restart without persisting credentials', async () => {
    const { mkdtemp, readFile, rm } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const directory = await mkdtemp(join(tmpdir(), 'lilka-free-state-'));
    const previous = process.env.LILKA_DATA_DIR;
    process.env.LILKA_DATA_DIR = directory;
    try {
      const service = new FreeResourceReadinessService({} as never);
      await service.onModuleInit();
      const config = ['model', { apiKey: 'private-secret' }];
      service.recordFailure('model', 'failed', config, new Error('429 private-secret'));
      service.recordSuccess('model', 'selected', config);
      await service.onModuleDestroy();
      expect(await readFile(join(directory, 'free-resource-readiness.json'), 'utf8')).not.toContain('private-secret');
      const restored = new FreeResourceReadinessService({} as never);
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
    const service = new FreeResourceReadinessService({} as never);
    const config = ['opencode-free', { name: 'opencode-zen' }];
    service.recordFailure('model', 'opencode-free', config, new Error("FreeTierError: OpenCode's free tier can only be used from within OpenCode"));
    expect(service.available('model', 'opencode-free', config)).toBe(false);
    expect(service.reports()[0]?.reason).toBe('model-unavailable');
  });
});
