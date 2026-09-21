import { expect, test } from 'bun:test';
import type { LanguageModelV3 } from '@ai-sdk/provider';
import { tool } from 'ai';
import { z } from 'zod';
import { wrapCognitiveMemoryTools } from '@/server/lilka/cognitive-runtime/application/services/cognitive-memory-write-tools';
import { CognitiveModelRouterService } from '@/server/lilka/cognitive-runtime/application/services/cognitive-model-router.service';
import { CognitivePolicySchema } from '@/server/shared/types/cognitive-policy';
import { emptyFreeModelPool } from '../../../../../fixtures/cognitive-runtime/empty-free-model-pool.fake';

const primary = '11111111-1111-4111-8111-111111111111';
const fallback = '22222222-2222-4222-8222-222222222222';
const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } };

function fixture(options: { outputs: string[]; fallbackOn: string[]; maxRetries?: number; failWrite?: boolean }) {
  const calls: string[] = [];
  const events: Record<string, unknown>[] = [];
  const writes: unknown[] = [];
  const router = new CognitiveModelRouterService(
    { findOne: async ({ where }: { where: { id: string } }) => ({ id: where.id, name: where.id, provider: { name: 'test' } }) } as never,
    {
      getModelInstanceAsync: async ({ name }: { name: string }): Promise<LanguageModelV3> => ({
        specificationVersion: 'v3',
        provider: 'test',
        modelId: name,
        supportedUrls: {},
        doGenerate: async () => {
          const text = options.outputs[calls.length] ?? '{"body":"recovered"}';
          calls.push(name);
          return { content: [{ type: 'text', text }], usage, warnings: [], finishReason: { unified: 'stop', raw: undefined } };
        },
        doStream: async () => {
          throw new Error('Argument authoring must not stream effects');
        },
      }),
    } as never,
    emptyFreeModelPool as never,
    {
      recordCognitiveOperation: async (event: Record<string, unknown>) => {
        events.push(event);
      },
    } as never,
  );
  const policy = CognitivePolicySchema.parse({
    version: 1,
    controller: 'generative',
    routes: {
      memory_write: {
        engines: [
          { kind: 'model', id: primary },
          { kind: 'model', id: fallback },
        ],
        fallbackOn: options.fallbackOn,
        maxRetries: options.maxRetries ?? 0,
      },
    },
  });
  const tools = wrapCognitiveMemoryTools({
    policy,
    models: router,
    tools: {
      write_operational_memory: tool({
        inputSchema: z.object({ body: z.string() }).strict(),
        execute: async (input) => {
          writes.push(input);
          if (options.failWrite) throw new Error('Persistence failed after effect');
          return input;
        },
      }),
    },
  });
  return { calls, events, writes, run: () => tools.write_operational_memory.execute!({ body: 'requested mutation' }, { toolCallId: 'write', messages: [] }) };
}

for (const output of ['', 'not JSON', '{"body":42}']) {
  test(`CRU-07/11/13/18 invalid writer output ${output} follows declared fallback before a single effect`, async () => {
    const f = fixture({ outputs: [output], fallbackOn: ['invalid_decision'] });
    expect(await f.run()).toEqual({ body: 'recovered' });
    expect(f.calls).toEqual([primary, fallback]);
    expect(f.writes).toEqual([{ body: 'recovered' }]);
    expect(f.events.map((event) => [event.outcome, event.reason])).toEqual([
      ['requested', undefined],
      ['rejected', 'invalid_decision'],
      ['fallback', 'invalid_decision'],
      ['requested', undefined],
      ['completed', undefined],
    ]);
  });
}

test('CRU-07/13 invalid writer output with fallback disabled records rejection, never completion or another request', async () => {
  const f = fixture({ outputs: ['{"body":42}'], fallbackOn: [], maxRetries: 2 });
  await expect(f.run()).rejects.toThrow();
  expect(f.calls).toEqual([primary]);
  expect(f.writes).toEqual([]);
  expect(f.events.map((event) => [event.outcome, event.reason])).toEqual([
    ['requested', undefined],
    ['rejected', 'invalid_decision'],
  ]);
});

test('CRU-07/13 invalid writer output retries only within the explicit route bound', async () => {
  const f = fixture({ outputs: ['{"body":42}'], fallbackOn: ['invalid_decision'], maxRetries: 1 });
  expect(await f.run()).toEqual({ body: 'recovered' });
  expect(f.calls).toEqual([primary, primary]);
  expect(f.writes).toEqual([{ body: 'recovered' }]);
  expect(f.events.map((event) => event.outcome)).toEqual(['requested', 'rejected', 'retry', 'requested', 'completed']);
});

test('CRU-07/10 a failed memory effect never replays writer inference or persistence', async () => {
  const f = fixture({ outputs: ['{"body":"valid mutation"}'], fallbackOn: ['error', 'invalid_decision'], maxRetries: 2, failWrite: true });
  await expect(f.run()).rejects.toThrow('Persistence failed after effect');
  expect(f.calls).toEqual([primary]);
  expect(f.writes).toEqual([{ body: 'valid mutation' }]);
  expect(f.events.map((event) => event.outcome)).toEqual(['requested', 'completed']);
});
