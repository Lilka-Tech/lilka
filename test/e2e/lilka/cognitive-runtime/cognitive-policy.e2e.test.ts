import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';
import { createPersistedRuntimeHarness } from '../../../fixtures/cognitive-runtime/persisted-runtime-harness';

let harness: Awaited<ReturnType<typeof createPersistedRuntimeHarness>>;
beforeAll(async () => {
  harness = await createPersistedRuntimeHarness({ withProject: true });
}, 30_000);
afterAll(async () => {
  await harness?.close();
});

describe('CRU persisted policies through Agent use cases, SDK executor, HTTP adapters and SQLite', () => {
  test.each([
    'memory',
    'knowledge',
  ] as const)('a %s context failure persists the user request and explicit failed assistant lifecycle', async (contextFailure) => {
    const result = await harness.run({ strategy: ExecutionStrategy.SYSTEM_2_ONLY, cognitivePreset: true, contextFailure, captureFailure: true });
    expect(result.failure).toMatchObject({ code: 'COGNITIVE_OPERATION_UNSUPPORTED', reason: 'fixture_context_failure' });
    expect(result.assistant?.lifecycleStatus).toBe('failed');
    expect(result.messages.some((message) => message.role === 'user')).toBe(true);
    expect(result.effect).toBeNull();
    expect(harness.stub.modelRequests).toHaveLength(0);
  });
  for (const strategy of Object.values(ExecutionStrategy)) {
    test(`${strategy} policy executes a typed effect and persists a completed conversation`, async () => {
      const result = await harness.run({ strategy, cognitivePreset: true });
      expect(result.effectivePolicy?.controller).toBe(
        strategy === ExecutionStrategy.SYSTEM_1_ONLY || strategy === ExecutionStrategy.SYSTEM_1_FIRST ? 'closed' : 'generative',
      );
      expect(result.effect).toEqual({ enabled: true, count: 2 });
      expect(result.toolEffects).toBe(1);
      expect(result.assistant?.lifecycleStatus).toBe('completed');
      expect(result.assistant?.streamParts?.some((p) => p.type === 'tool-result' && p.toolName === 'record_status')).toBe(true);
      if (strategy === ExecutionStrategy.SYSTEM_1_ONLY || strategy === ExecutionStrategy.SYSTEM_1_FIRST) expect(harness.stub.modelRequests).toHaveLength(0);
    }, 20_000);
  }
  test('custom closed policy has no dependence on its preset label or an old model', async () => {
    const result = await harness.run({
      strategy: ExecutionStrategy.SYSTEM_1_ONLY,
      noGenerativeModel: true,
      customizePolicy: (policy) => ({
        ...policy,
        preset: undefined,
        memory: { ...policy.memory, retrieval: false },
        knowledge: { ...policy.knowledge, retrieval: false },
      }),
    });
    expect(result.effectivePolicy?.preset).toBeUndefined();
    expect(result.storedAgent.model).toBeNull();
    expect(result.effect).toEqual({ enabled: true, count: 2 });
    expect(result.assistant?.lifecycleStatus).toBe('completed');
    expect(harness.stub.modelRequests).toHaveLength(0);
  }, 20_000);
  test('closed policy rejects open arguments explicitly without generation', async () => {
    const result = await harness.run({ strategy: ExecutionStrategy.SYSTEM_1_ONLY, cognitivePreset: true, openContent: true, captureFailure: true });
    expect(result.failure).toBeInstanceOf(Error);
    expect(result.effect).toBeNull();
    expect(result.assistant?.lifecycleStatus).toBe('failed');
    expect(harness.stub.modelRequests).toHaveLength(0);
  }, 20_000);
  test('configured escalation fills open arguments and returns to closed control', async () => {
    const result = await harness.run({ strategy: ExecutionStrategy.SYSTEM_1_FIRST, cognitivePreset: true, openContent: true });
    expect(result.effect).toEqual({ enabled: true, count: 2, note: 'Local model wrote this report.' });
    expect(result.toolEffects).toBe(1);
    expect(result.assistant?.lifecycleStatus).toBe('completed');
    expect(harness.stub.modelRequests).toHaveLength(1);
  }, 20_000);
});
