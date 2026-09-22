import { afterEach, expect, test } from 'bun:test';
import { CognitiveModelRouterService } from '@/server/lilka/cognitive-runtime/application/services/cognitive-model-router.service';
import { publishCognitiveOperation } from '@/server/shared/modules/ai/cognitive-operation-events';
import { CognitivePolicySchema } from '@/server/shared/types/cognitive-policy';
import { agentId, cleanup, conversationId, fixture, settle } from '../../../../../../../fixtures/cognitive-runtime/closed-conversation-production.fixture';

afterEach(() => {
  for (const close of cleanup.splice(0)) close();
});
const decision = '33333333-3333-4333-8333-333333333333';
const alternative = '44444444-4444-4444-8444-444444444444';
const modelId = '55555555-5555-4555-8555-555555555555';

test('System 1 Only retries only its declared decision engine sequence and executes one effect', async () => {
  const calls: string[] = [];
  const policy = CognitivePolicySchema.parse({
    version: 1,
    controller: 'closed',
    routes: {
      loop: {
        engines: [
          { kind: 'decision', id: decision },
          { kind: 'decision', id: alternative },
        ],
        fallbackOn: ['error'],
      },
    },
  });
  const f = fixture({ policy, failDecisionOnce: true, engineCalls: calls });
  const run = await f.router.startConversationGeneration({ agentId, conversationId, userPrompt: 'read project status' } as any);
  const result = await settle(f.service, run.runId);
  expect(result.status).toBe('completed');
  expect(calls).toEqual([decision, alternative, decision]);
  expect(result.closedTrace?.map((entry) => entry.engine?.configuredEngineId ?? entry.kind)).toEqual([decision, alternative, 'effect', decision]);
  expect(result.closedTrace?.[0]?.fallback).toBe(`error:decision:${alternative}`);
  expect(f.effects).toEqual([{ query: 'read project status' }]);
  expect(f.generativeCalls()).toBe(0);
  expect(JSON.parse(f.messages.at(-1).text).outcomes.at(-1)).toMatchObject({ status: 'completed', result: [{ status: 'ready', evidence: 'project:local' }] });
});

test('System 1 First dispatches real configured generation then returns the result to closed control', async () => {
  const calls: string[] = [];
  const router = new CognitiveModelRouterService(
    { findOne: async () => ({ id: modelId, name: modelId, provider: { name: 'local', apiKey: '', baseUrl: 'http://localhost' } }) } as any,
    {
      getModelInstanceAsync: async () => ({
        specificationVersion: 'v3',
        provider: 'local',
        modelId,
        supportedUrls: {},
        doGenerate: async () => {
          calls.push(modelId);
          return {
            content: [{ type: 'text', text: 'Use the permitted project status tool.' }],
            finishReason: { unified: 'stop' },
            usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } },
            warnings: [],
          };
        },
      }),
    } as any,
    {} as any,
    {
      recordCognitiveOperation: async (payload: any) => {
        publishCognitiveOperation(payload);
      },
    } as any,
  );
  const policy = CognitivePolicySchema.parse({
    version: 1,
    controller: 'closed',
    routes: {
      loop: { engines: [{ kind: 'decision', id: decision }], fallbackOn: ['error'], escalateTo: 'generation' },
      generation: { engines: [{ kind: 'model', id: modelId }] },
    },
  });
  const f = fixture({ policy, failDecisionOnce: true, engineCalls: calls, generativeRouter: router });
  const started = await f.router.startConversationGeneration({ agentId, conversationId, userPrompt: 'read project status' } as any);
  const result = await settle(f.service, started.runId);
  expect(result.status).toBe('completed');
  expect(calls).toEqual([decision, modelId, decision, decision, decision]);
  expect(f.effects).toEqual([{ query: 'read project status' }]);
  expect(result.closedTrace?.filter((entry) => entry.kind === 'generation').map((entry) => [entry.engine?.configuredEngineId, entry.outcome])).toEqual([
    [modelId, 'requested'],
    [modelId, 'completed'],
  ]);
  expect(JSON.parse(f.messages.at(-1).text).outcomes.at(-1)).toMatchObject({
    status: 'completed',
    result: [{ text: 'Use the permitted project status tool.' }, { status: 'ready', evidence: 'project:local' }],
  });
});

test.each([true, false])('malformed decisions follow only the explicitly permitted invalid_decision fallback: %s', async (allowed) => {
  const calls: string[] = [];
  const policy = CognitivePolicySchema.parse({
    version: 1,
    controller: 'closed',
    routes: {
      loop: {
        engines: [
          { kind: 'decision', id: decision },
          { kind: 'decision', id: alternative },
        ],
        fallbackOn: allowed ? ['invalid_decision'] : ['error'],
      },
    },
  });
  const f = fixture({ policy, missingAnswerOnce: true, engineCalls: calls });
  const started = await f.router.startConversationGeneration({ agentId, conversationId, userPrompt: 'read project status' } as any);
  const result = await settle(f.service, started.runId);
  expect(result.status).toBe(allowed ? 'completed' : 'error');
  expect(calls).toEqual(allowed ? [decision, alternative, decision] : [decision]);
  expect(f.effects).toEqual(allowed ? [{ query: 'read project status' }] : []);
  expect(f.generativeCalls()).toBe(0);
  if (allowed) expect(result.closedTrace?.[0]?.fallback).toBe(`invalid_decision:decision:${alternative}`);
});
