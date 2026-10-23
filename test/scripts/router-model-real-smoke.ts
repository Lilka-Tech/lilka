/** Real local inference and real HTTP model transport through the router SDK boundary.
 * Run: bun test/scripts/router-model-real-smoke.ts
 * Requires an explicitly configured compatible ROUTER_LOCAL_MODEL_URL/MODEL.
 */
import assert from 'node:assert/strict';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { LanguageModelV3 } from '@ai-sdk/provider';
import { generateText, stepCountIs, tool } from 'ai';
import { z } from 'zod';
import { createRouterLanguageModel } from '@/server/shared/modules/ai/router-language-model';
import type { CustomModelRouterConfig } from '@/server/shared/types/custom-model-router';

const ref = (id: string) => ({ type: 'model' as const, id: id as `${string}-${string}-${string}-${string}-${string}` });
const config: CustomModelRouterConfig = {
  version: 1,
  candidates: [ref('10000000-0000-4000-8000-000000000001'), ref('10000000-0000-4000-8000-000000000002')],
  decisionModel: ref('10000000-0000-4000-8000-000000000003'),
  mode: 'select',
  timeoutMs: 60000,
  decisionTimeoutMs: 60000,
  maxOutputTokens: 128,
  criteria: 'Choose the accurate answer that follows the user request. Do not favor verbose answers.',
};
const calls: Array<{ model: string; started: number; finished: number; tools: boolean }> = [];
let effects = 0;
const fixture = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  async fetch(request) {
    const body = (await request.json()) as any;
    const started = Date.now();
    await Bun.sleep(body.model.startsWith('candidate-') ? 70 : 1);
    calls.push({ model: body.model, started, finished: Date.now(), tools: !!body.tools?.length });
    const continuation = body.messages.some((message: any) => message.role === 'tool');
    const message =
      body.model === 'decision'
        ? { role: 'assistant', content: '{"action":"select","candidateIds":["candidate-2"]}' }
        : continuation
          ? { role: 'assistant', content: 'Verified tool result: 42' }
          : {
              role: 'assistant',
              content: null,
              tool_calls: [
                { id: `call-${body.model}`, type: 'function', function: { name: 'fixture_effect', arguments: JSON.stringify({ candidate: body.model }) } },
              ],
            };
    return Response.json({
      id: `http-${calls.length}`,
      object: 'chat.completion',
      created: 1,
      model: body.model,
      choices: [{ index: 0, message, finish_reason: 'tool_calls' in message ? 'tool_calls' : 'stop' }],
      usage: { prompt_tokens: 10, completion_tokens: 8, total_tokens: 18 },
    });
  },
});
try {
  const provider = createOpenAICompatible({ name: 'router-http-fixture', baseURL: `http://127.0.0.1:${fixture.port}/v1`, apiKey: 'fixture' });
  const model = createRouterLanguageModel({
    id: 'fixture-router',
    name: 'fixture-router',
    config,
    candidates: [
      { id: 'candidate-a', model: provider('candidate-a') },
      { id: 'candidate-b', model: provider('candidate-b') },
    ],
    decisionModel: provider('decision'),
  });
  const result = await generateText({
    model,
    prompt: 'Execute fixture_effect once and report the result.',
    maxRetries: 0,
    stopWhen: stepCountIs(3),
    tools: {
      fixture_effect: tool({
        description: 'Record one reversible local test effect.',
        inputSchema: z.object({ candidate: z.string() }),
        execute: async ({ candidate }) => {
          assert.equal(candidate, 'candidate-b', 'Discarded tool proposal must never execute');
          effects += 1;
          return 42;
        },
      }),
    },
  });
  assert.equal(effects, 1);
  assert.equal(result.text, 'Verified tool result: 42');
  assert.equal(calls.filter((call) => call.model === 'decision').length, 2, 'Every tool continuation must pass the decision model');
  assert.ok(
    calls.filter((call) => call.model === 'decision').every((call) => !call.tools),
    'Decisor must not receive tools',
  );
  const firstA = calls.find((call) => call.model === 'candidate-a')!;
  const firstB = calls.find((call) => call.model === 'candidate-b')!;
  assert.ok(firstA.started < firstB.finished && firstB.started < firstA.finished, 'Candidate HTTP requests must overlap');
  console.log(JSON.stringify({ stage: 'http-tool-integration', ok: true, requests: calls.length, decisions: 2, effects, parallel: true }));
} finally {
  fixture.stop(true);
}

const localUrl = process.env.ROUTER_LOCAL_MODEL_URL;
const modelName = process.env.ROUTER_LOCAL_MODEL;
if (!localUrl || !modelName) throw new Error('Set ROUTER_LOCAL_MODEL_URL and ROUTER_LOCAL_MODEL explicitly');
const provider = createOpenAICompatible({ name: 'local-real-router', baseURL: localUrl, apiKey: 'local' });
const local = provider(modelName) as LanguageModelV3;
const degraded: LanguageModelV3 = {
  ...local,
  specificationVersion: 'v3',
  provider: local.provider,
  modelId: local.modelId,
  supportedUrls: local.supportedUrls,
  doGenerate: (call) =>
    local.doGenerate({ ...call, prompt: [{ role: 'user', content: [{ type: 'text', text: 'Return exactly the digit 5. No explanation.' }] }] }),
  doStream: local.doStream.bind(local),
};
const model = createRouterLanguageModel({
  id: 'local-router',
  name: 'Local router real inference',
  config,
  candidates: [
    { id: 'local-degraded', model: degraded },
    { id: 'local-accurate', model: local },
  ],
  decisionModel: local,
});
const started = Date.now();
const result = await generateText({ model, prompt: 'Quanto é 2 + 2? Responda apenas o número.', maxRetries: 0 });
console.log(
  JSON.stringify({
    stage: 'real-local-quality-probe',
    correct: result.text.trim() === '4',
    selected: result.providerMetadata?.router?.candidateIds,
    answer: result.text,
    note: 'Degraded candidate returns 5, accurate candidate answers original 2+2 prompt. This measures evaluator quality, not orchestration correctness.',
  }),
);
assert.ok(['4', '5'].includes(result.text.trim()), 'Real generation must return one completed candidate');
if (process.env.ROUTER_REQUIRE_QUALITY === '1') assert.equal(result.text.trim(), '4', 'Configured evaluator failed the controlled arithmetic quality probe');
console.log(
  JSON.stringify({
    stage: 'real-local-inference',
    ok: true,
    model: modelName,
    answer: result.text,
    durationMs: Date.now() - started,
    usage: result.usage,
    metadata: result.providerMetadata,
  }),
);

const synthesis = createRouterLanguageModel({
  id: 'local-synthesis',
  name: 'Local router real synthesis',
  config: { ...config, mode: 'synthesize' },
  candidates: [
    { id: 'local-a', model: local },
    { id: 'local-b', model: local },
  ],
  decisionModel: local,
  synthesisModel: local,
});
const merged = await generateText({ model: synthesis, prompt: 'Quanto é 2 + 2? Responda apenas o número.', maxRetries: 0 });
assert.equal(merged.text.trim(), '4');
assert.equal(merged.providerMetadata?.router?.action, 'synthesize');
console.log(JSON.stringify({ stage: 'real-local-synthesis', ok: true, answer: merged.text, metadata: merged.providerMetadata }));
