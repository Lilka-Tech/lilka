import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { CognitivePolicy } from '@/server/lilka/cognitive-runtime/domain/types/cognitive-policy.types';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';
import { createPersistedRuntimeHarness } from '../../../fixtures/cognitive-runtime/persisted-runtime-harness';
import { createRealLmStudioHarness } from '../../../fixtures/cognitive-runtime/real-lmstudio-harness';

const enabled = process.env.LILKA_COGNITIVE_LMSTUDIO === '1';

describe.skipIf(!enabled)('CRU-01/03/09/29 persisted Agents using actual LM Studio inference', () => {
  let harness: Awaited<ReturnType<typeof createPersistedRuntimeHarness>>;
  beforeAll(async () => {
    const connection = await createRealLmStudioHarness();
    const model = { name: connection.modelName, baseUrl: connection.model.provider.baseUrl };
    await connection.close();
    harness = await createPersistedRuntimeHarness({ model, withProject: true });
  }, 30_000);
  afterAll(async () => {
    await harness?.close();
  });

  function actualModelPolicy(policy: CognitivePolicy): CognitivePolicy {
    return {
      ...policy,
      routes: Object.fromEntries(
        Object.entries(policy.routes).map(([operation, route]) => [
          operation,
          {
            ...route,
            engines: route.engines.map(() => ({ kind: 'model' as const, id: harness.model.id })),
            minConfidence: undefined,
            timeoutMs: 90_000,
          },
        ]),
      ),
      memory: { ...policy.memory, retrieval: false },
      knowledge: { ...policy.knowledge, retrieval: false },
    };
  }

  test('closed custom Agent selects a complete action sequence with no open generation route or legacy model', async () => {
    const result = await harness.run(
      {
        strategy: ExecutionStrategy.SYSTEM_1_ONLY,
        noGenerativeModel: true,
        userPrompt: 'Call record_status exactly once with enabled true and count 2, then finish. This is the complete task.',
        customizePolicy: (policy) => ({ ...actualModelPolicy(policy), preset: undefined }),
      },
      AbortSignal.timeout(150_000),
    );
    expect(result.storedAgent.model).toBeNull();
    expect(result.storedAgent.cognitivePolicy?.controller).toBe('closed');
    expect(result.storedAgent.cognitivePolicy?.routes.generation).toBeUndefined();
    expect(result.effect).toEqual({ enabled: true, count: 2 });
    expect(result.toolEffects).toBe(1);
    expect(result.assistant?.lifecycleStatus).toBe('completed');
    expect(result.trace?.status).toBe('completed');
    expect(result.assistant?.streamParts?.some((part) => part.type === 'tool-result' && part.toolName === 'record_status')).toBe(true);
    expect(
      result.cognitiveEvents.some(
        (event) => event.payload?.operation === 'loop' && event.payload?.outcome === 'completed' && event.payload?.source === 'explicit',
      ),
    ).toBe(true);
    expect(result.cognitiveEvents.some((event) => event.payload?.operation === 'generation')).toBe(false);
    expect(harness.stub.requests).toHaveLength(0);
    expect(harness.stub.modelRequests).toHaveLength(0);
    console.info(
      JSON.stringify({
        model: harness.model.name,
        boundary: 'actual-persisted-closed-agent',
        effect: result.effect,
        lifecycle: result.assistant?.lifecycleStatus,
        status: 'PASS',
      }),
    );
  }, 160_000);

  for (const explicitPolicy of [false, true]) {
    test(`${explicitPolicy ? 'System 2 Only policy' : 'legacy Agent'} executes a real model tool call and persists completion`, async () => {
      const result = await harness.run(
        {
          strategy: ExecutionStrategy.SYSTEM_2_ONLY,
          ...(explicitPolicy ? { customizePolicy: actualModelPolicy } : {}),
          userPrompt: 'Call record_status exactly once with enabled true and count 2. After the tool succeeds, reply with RECORDED and stop.',
        },
        AbortSignal.timeout(150_000),
      );
      expect(Boolean(result.storedAgent.cognitivePolicy)).toBe(explicitPolicy);
      expect(result.effect).toEqual({ enabled: true, count: 2 });
      expect(result.toolEffects).toBe(1);
      expect(result.assistant?.lifecycleStatus).toBe('completed');
      expect(result.assistant?.content).toContain('RECORDED');
      expect(harness.stub.requests).toHaveLength(0);
      expect(harness.stub.modelRequests).toHaveLength(0);
      console.info(
        JSON.stringify({
          model: harness.model.name,
          boundary: 'actual-persisted-generative-agent',
          explicitPolicy,
          effect: result.effect,
          lifecycle: result.assistant?.lifecycleStatus,
          status: 'PASS',
        }),
      );
    }, 160_000);
  }

  for (const strategy of [ExecutionStrategy.SYSTEM_2_FIRST, ExecutionStrategy.SYSTEM_1_FIRST]) {
    test(`${strategy} uses real closed selections and fills mixed arguments with its configured engines`, async () => {
      const note = `local-note-${crypto.randomUUID()}`;
      const result = await harness.run(
        {
          strategy,
          customizePolicy: actualModelPolicy,
          openContent: true,
          userPrompt: `Call record_status exactly once with enabled true, count 2, and note exactly ${note}. Then finish.`,
        },
        AbortSignal.timeout(150_000),
      );
      expect(result.storedAgent.cognitivePolicy?.preset).toBe(strategy);
      expect(result.effect).toEqual({ enabled: true, count: 2, note });
      expect(result.toolEffects).toBe(1);
      expect(result.assistant?.lifecycleStatus).toBe('completed');
      expect(harness.stub.requests).toHaveLength(0);
      expect(harness.stub.modelRequests).toHaveLength(0);
      console.info(
        JSON.stringify({ model: harness.model.name, boundary: 'actual-persisted-mixed-arguments', strategy, effect: result.effect, status: 'PASS' }),
      );
    }, 160_000);
  }
});
