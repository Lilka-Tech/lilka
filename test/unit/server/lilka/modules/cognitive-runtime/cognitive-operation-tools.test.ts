import { expect, test } from 'bun:test';
import type { LanguageModelV3 } from '@ai-sdk/provider';
import { cognitiveOperationTools } from '@/server/lilka/cognitive-runtime/application/services/cognitive-operation-tools';
import { CognitivePolicySchema } from '@/server/lilka/cognitive-runtime/domain/types/cognitive-policy.types';

const policy = CognitivePolicySchema.parse({
  version: 1,
  controller: 'generative',
  routes: { coding: { engines: [{ kind: 'model', id: '11111111-1111-4111-8111-111111111111' }] } },
});

test('CRU-12/14 role tools expose only configured roles and forward only the supplied task context', async () => {
  const calls: unknown[] = [];
  const prompts: unknown[] = [];
  const model: LanguageModelV3 = {
    specificationVersion: 'v3',
    provider: 'test',
    modelId: 'code',
    supportedUrls: {},
    doStream: async () => {
      throw new Error('unexpected streaming');
    },
    doGenerate: async (params) => {
      prompts.push(params);
      return {
        content: [{ type: 'text', text: 'return 42;' }],
        finishReason: { unified: 'stop', raw: undefined },
        warnings: [],
        usage: { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } },
      };
    },
  };
  const router = {
    createModel: (...args: unknown[]) => {
      calls.push(args);
      return model;
    },
  };
  const tools = cognitiveOperationTools(policy, router as never, { traceId: 'trace' });
  expect(Object.keys(tools)).toEqual(['cognitive_coding']);
  const result = await tools.cognitive_coding.execute!(
    { instruction: 'Implement a function returning 42.' },
    { toolCallId: 'c', messages: [{ role: 'user', content: 'unrelated history and secret' }] },
  );
  expect(result).toBe('return 42;');
  expect(calls).toEqual([[policy, 'coding', { traceId: 'trace' }]]);
  expect(JSON.stringify(prompts)).toContain('Implement a function returning 42.');
  expect(JSON.stringify(prompts)).not.toContain('unrelated history and secret');
  expect(JSON.stringify(prompts)).not.toContain('tool-call');
});
