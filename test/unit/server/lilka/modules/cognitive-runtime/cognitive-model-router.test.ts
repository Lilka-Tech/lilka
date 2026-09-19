import { describe, expect, it, mock, test } from 'bun:test';
import type { LanguageModelV3, LanguageModelV3CallOptions, LanguageModelV3StreamPart } from '@ai-sdk/provider';
import { CognitiveModelRouterService } from '@/server/lilka/cognitive-runtime/application/services/cognitive-model-router.service';
import { CognitivePolicySchema } from '@/server/lilka/cognitive-runtime/domain/types/cognitive-policy.types';

const first = '11111111-1111-4111-8111-111111111111';
const second = '22222222-2222-4222-8222-222222222222';
const params: LanguageModelV3CallOptions = { prompt: [{ role: 'user', content: [{ type: 'text', text: 'Write the result' }] }] };
const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } };
function model(text: string): LanguageModelV3 {
  return {
    specificationVersion: 'v3',
    provider: 'test',
    modelId: text,
    supportedUrls: {},
    doGenerate: async () => ({ content: [{ type: 'text', text }], finishReason: { unified: 'stop', raw: undefined }, usage, warnings: [] }),
    doStream: async () => ({
      stream: new ReadableStream({
        start(c) {
          c.enqueue({ type: 'stream-start', warnings: [] });
          c.enqueue({ type: 'text-start', id: 't' });
          c.enqueue({ type: 'text-delta', id: 't', delta: text });
          c.enqueue({ type: 'text-end', id: 't' });
          c.enqueue({ type: 'finish', finishReason: { unified: 'stop', raw: undefined }, usage });
          c.close();
        },
      }),
    }),
  };
}
function fixture(overrides: Record<string, LanguageModelV3> = {}) {
  const events: Record<string, unknown>[] = [];
  const calls: string[] = [];
  const registry = {
    findOne: async ({ where }: { where: { id: string } }) => ({
      id: where.id,
      name: where.id,
      supportsTools: true,
      provider: { name: 'local', apiKey: 'secret', baseUrl: 'http://localhost' },
    }),
  };
  const ai = {
    getModelInstanceAsync: async ({ name }: { name: string }) => {
      calls.push(name);
      return overrides[name] ?? model(name);
    },
  };
  const router = new CognitiveModelRouterService(
    registry as never,
    ai as never,
    {
      recordCognitiveOperation: async (event: Record<string, unknown>) => {
        events.push(event);
      },
    } as never,
  );
  return { router, calls, events };
}
function policy(fallbackOn: string[] = []) {
  return CognitivePolicySchema.parse({
    version: 1,
    controller: 'generative',
    routes: {
      loop: { engines: [{ kind: 'model', id: first }] },
      coding: { engines: [{ kind: 'model', id: second }] },
      generation: {
        engines: [
          { kind: 'model', id: first },
          { kind: 'model', id: second },
        ],
        fallbackOn,
        timeoutMs: 100,
      },
    },
  });
}
async function read(stream: ReadableStream<LanguageModelV3StreamPart>) {
  const output: LanguageModelV3StreamPart[] = [];
  for await (const part of stream) output.push(part);
  return output;
}

test('CRU-07/13 semantic validation stays inside the attempt deadline and uses the configured timeout fallback', async () => {
  const f = fixture();
  const result = await f.router
    .createModel(policy(['timeout']), 'generation', {}, async (text) => {
      if (text === first) await new Promise<never>(() => {});
    })
    .doGenerate(params);
  expect(result.content).toEqual([{ type: 'text', text: second }]);
  expect(f.calls).toEqual([first, second]);
  expect(f.events.filter((event) => event.outcome === 'completed').map((event) => event.engine)).toEqual([{ kind: 'model', id: second }]);
  expect(f.events.find((event) => event.outcome === 'fallback')).toMatchObject({ reason: 'timeout' });
});

test('CRU-13 cancellation during semantic validation never completes or selects a fallback engine', async () => {
  const f = fixture();
  const abort = new AbortController();
  const result = f.router
    .createModel(policy(['timeout', 'error', 'invalid_decision']), 'generation', {}, async () => {
      abort.abort(new Error('cancel validation'));
      await new Promise<never>(() => {});
    })
    .doGenerate({ ...params, abortSignal: abort.signal });
  await expect(result).rejects.toThrow('cancel validation');
  expect(f.calls).toEqual([first]);
  expect(f.events.map((event) => event.outcome)).toEqual(['requested']);
});

describe('CRU-03/07/13/14/26 configured model routes', () => {
  it('uses the requested role model and existing provider without resolving a legacy default', async () => {
    const { router, calls, events } = fixture();
    const result = await router.createModel(policy(), 'coding', { traceId: 'trace' }).doGenerate(params);
    expect(result.content).toEqual([{ type: 'text', text: second }]);
    expect(calls).toEqual([second]);
    expect(events.map((e) => [e.operation, e.outcome, e.engine])).toEqual([
      ['coding', 'requested', { kind: 'model', id: second }],
      ['coding', 'completed', { kind: 'model', id: second }],
    ]);
    expect(events.map((event) => event.engineName)).toEqual([second, second]);
    expect(JSON.stringify(events)).not.toContain('secret');
  });
  it('does not substitute the loop model for a disabled operation', async () => {
    const { router, calls } = fixture();
    await expect(router.createModel(policy(), 'reasoning', {}).doGenerate(params)).rejects.toThrow('COGNITIVE_OPERATION_UNSUPPORTED');
    expect(calls).toEqual([]);
  });
  it('uses ordered fallback only for declared errors and records the transition', async () => {
    const failed = {
      ...model('bad'),
      doStream: async () => {
        throw new Error('provider secret');
      },
    };
    const { router, calls, events } = fixture({ [first]: failed });
    const result = await router.createModel(policy(['error']), 'generation', {}).doStream(params);
    expect((await read(result.stream)).some((p) => p.type === 'text-delta' && p.delta === second)).toBe(true);
    expect(calls).toEqual([first, second]);
    expect(events.find((e) => e.outcome === 'fallback')).toMatchObject({ engine: { id: first }, destination: { id: second }, reason: 'error' });
    expect(JSON.stringify(events)).not.toContain('provider secret');
  });
  it('fails without configured fallback even when a second engine is listed', async () => {
    const failed = {
      ...model('bad'),
      doGenerate: async () => {
        throw new Error('down');
      },
    };
    const { router, calls } = fixture({ [first]: failed });
    await expect(router.createModel(policy(), 'generation', {}).doGenerate(params)).rejects.toThrow('down');
    expect(calls).toEqual([first]);
  });
  it('times out an uncooperative engine and uses only the declared timeout fallback', async () => {
    const stalled = { ...model('bad'), doStream: async () => new Promise<never>(() => {}) };
    const { router, calls, events } = fixture({ [first]: stalled });
    const result = await router.createModel(policy(['timeout']), 'generation', {}).doStream(params);
    await read(result.stream);
    expect(calls).toEqual([first, second]);
    expect(events.some((e) => e.reason === 'timeout' && e.outcome === 'fallback')).toBe(true);
  });
  it('cancels without resolving another engine', async () => {
    const abort = new AbortController();
    const stalled = {
      ...model('bad'),
      doStream: async () => {
        abort.abort(new Error('cancelled'));
        return new Promise<never>(() => {});
      },
    };
    const { router, calls } = fixture({ [first]: stalled });
    await expect(router.createModel(policy(['error', 'timeout']), 'generation', {}).doStream({ ...params, abortSignal: abort.signal })).rejects.toThrow(
      'cancelled',
    );
    expect(calls).toEqual([first]);
  });
  it('propagates failure after published output without replaying on another engine', async () => {
    const broken = {
      ...model('bad'),
      doStream: async () => ({
        stream: new ReadableStream<LanguageModelV3StreamPart>({
          start(c) {
            c.enqueue({ type: 'text-delta', id: 't', delta: 'partial' });
            c.enqueue({ type: 'error', error: new Error('late failure') });
            c.close();
          },
        }),
      }),
    };
    const { router, calls, events } = fixture({ [first]: broken });
    const result = await router.createModel(policy(['error']), 'generation', {}).doStream(params);
    await expect(read(result.stream)).rejects.toThrow('late failure');
    expect(calls).toEqual([first]);
    expect(events.some((e) => e.outcome === 'rejected' && e.reason === 'error_after_output')).toBe(true);
  });
  it('bounds a stalled stream after initial output', async () => {
    const cancel = mock(() => {});
    const stalled = {
      ...model('bad'),
      doStream: async () => ({
        stream: new ReadableStream<LanguageModelV3StreamPart>({
          start(c) {
            c.enqueue({ type: 'text-delta', id: 't', delta: 'partial' });
          },
          cancel,
        }),
      }),
    };
    const { router, calls } = fixture({ [first]: stalled });
    const result = await router.createModel(policy(['timeout']), 'generation', {}).doStream(params);
    await expect(read(result.stream)).rejects.toThrow('cognitive_engine_timeout');
    expect(calls).toEqual([first]);
    expect(cancel).toHaveBeenCalled();
  });
});

test('CRU-07 generator escalation uses the declared destination and journals both operations', async () => {
  const failed = {
    ...model('bad'),
    doGenerate: async () => {
      throw new Error('down');
    },
  };
  const { router, calls, events } = fixture({ [first]: failed });
  const configured = policy();
  configured.routes.coding = {
    ...configured.routes.generation!,
    engines: [{ kind: 'model', id: first as never }],
    fallbackOn: ['error'],
    escalateTo: 'generation',
  };
  configured.routes.generation = { ...configured.routes.generation!, engines: [{ kind: 'model', id: second as never }] };
  const result = await router.createModel(configured, 'coding', {}).doGenerate(params);
  expect(result.content).toEqual([{ type: 'text', text: second }]);
  expect(calls).toEqual([first, second]);
  expect(events.find((e) => e.outcome === 'escalated')).toMatchObject({ operation: 'coding', escalationOperation: 'generation', reason: 'error' });
  expect(events.at(-1)).toMatchObject({ operation: 'generation', outcome: 'completed' });
});

test('CRU-05 rejects an escalation cycle before resolving a provider', () => {
  const { router, calls } = fixture();
  const configured = policy();
  configured.routes.coding = { ...configured.routes.coding!, escalateTo: 'generation' };
  configured.routes.generation = { ...configured.routes.generation!, escalateTo: 'coding' };
  expect(() => router.createModel(configured, 'coding', {})).toThrow('cycles');
  expect(calls).toEqual([]);
});

test('CRU-05 required model calls reject incompatible confidence and tool capabilities before inference', async () => {
  const { router, calls } = fixture();
  const configured = policy();
  configured.routes.coding = { ...configured.routes.coding!, minConfidence: 0.8 };
  await expect(router.createModel(configured, 'coding', {}).doGenerate(params)).rejects.toThrow('confidence_unsupported');
  expect(calls).toEqual([]);
  const resolve = mock(async () => model('unexpected'));
  const noTools = new CognitiveModelRouterService(
    { findOne: async () => ({ id: first, name: 'plain', supportsTools: false, provider: { name: 'local' } }) } as never,
    { getModelInstanceAsync: resolve } as never,
  );
  await expect(
    noTools.createModel(policy(), 'loop', {}).doGenerate({ ...params, tools: [{ type: 'function', name: 'write', inputSchema: { type: 'object' } }] }),
  ).rejects.toThrow('tool_calling_unsupported');
  expect(resolve).not.toHaveBeenCalled();
});

test('CRU-07 empty/error generations are explicit failures and recover only through configured fallback', async () => {
  const empty = {
    ...model('empty'),
    doGenerate: async () => ({ content: [], finishReason: { unified: 'stop' as const, raw: undefined }, usage, warnings: [] }),
  };
  const blocked = fixture({ [first]: empty });
  await expect(blocked.router.createModel(policy(), 'generation', {}).doGenerate(params)).rejects.toThrow('cognitive_engine_empty_output');
  expect(blocked.calls).toEqual([first]);
  const recovered = fixture({ [first]: empty });
  const result = await recovered.router.createModel(policy(['error']), 'generation', {}).doGenerate(params);
  expect(result.content).toEqual([{ type: 'text', text: second }]);
  expect(recovered.calls).toEqual([first, second]);
  expect(recovered.events.find((event) => event.outcome === 'fallback')?.reason).toBe('error');
});
