import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';
import type { CognitiveOperationChunk } from '@/server/shared/types/cognitive-operation-event';
import { createPersistedRuntimeHarness } from '../../../fixtures/cognitive-runtime/persisted-runtime-harness';

let harness: Awaited<ReturnType<typeof createPersistedRuntimeHarness>>;
beforeAll(async () => {
  harness = await createPersistedRuntimeHarness({ withProject: true });
}, 30_000);
afterAll(async () => {
  await harness?.close();
});
const audit = (parts: Array<{ type: string }> = []) => parts.filter((part) => part.type === 'cognitive-operation') as CognitiveOperationChunk[];

describe('CRU-27 cognitive events survive free conversation persistence', () => {
  test('a custom closed Agent streams its exact engines and reloads the same event IDs without a project trace', async () => {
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
    expect(result.trace).not.toBeNull();
    expect(result.assistant?.lifecycleStatus).toBe('completed');
    const live = audit(result.events);
    const persisted = audit(result.assistant?.streamParts);
    expect(live.length).toBeGreaterThan(0);
    expect(persisted.map((event) => event.eventId)).toEqual(live.map((event) => event.eventId));
    expect(
      live.some((event) => event.payload.operation === 'loop' && event.payload.engine?.id === result.effectivePolicy?.routes.loop?.engines[0].id),
    ).toBe(true);
    expect(live.every((event) => event.payload.agentId === result.storedAgent.id)).toBe(true);
    const sequence = (parts: Array<Record<string, unknown>>) => [
      ...new Set(
        parts.flatMap((part) =>
          part.type === 'cognitive-operation'
            ? [String(part.eventId)]
            : part.type === 'tool-call' || part.type === 'tool-result'
              ? [`${part.type}:${part.toolCallId}`]
              : [],
        ),
      ),
    ];
    expect(sequence(result.assistant?.streamParts ?? [])).toEqual(sequence(result.events));
    expect(harness.stub.modelRequests).toHaveLength(0);
  }, 20_000);
  test('a failed closed operation persists its audit history with the failed assistant', async () => {
    const result = await harness.run({ strategy: ExecutionStrategy.SYSTEM_1_ONLY, cognitivePreset: true, openContent: true, captureFailure: true });
    expect(result.assistant?.lifecycleStatus).toBe('failed');
    expect(result.failure).toBeInstanceOf(Error);
    expect(audit(result.events).length).toBeGreaterThan(0);
    expect(audit(result.assistant?.streamParts).map((event) => event.eventId)).toEqual(audit(result.events).map((event) => event.eventId));
    expect(result.effect).toBeNull();
    expect(harness.stub.modelRequests).toHaveLength(0);
  }, 20_000);
  test('cancellation during a closed engine request preserves its event and cancelled lifecycle without tool effects', async () => {
    const abort = new AbortController();
    const result = await harness.run(
      {
        strategy: ExecutionStrategy.SYSTEM_1_ONLY,
        cognitivePreset: true,
        captureFailure: true,
        decision: { onRequest: () => abort.abort(new DOMException('Cancelled by test', 'AbortError')) },
      },
      abort.signal,
    );
    expect(result.assistant?.lifecycleStatus).toBe('cancelled');
    expect(audit(result.events).length).toBeGreaterThan(0);
    expect(audit(result.assistant?.streamParts).map((event) => event.eventId)).toEqual(audit(result.events).map((event) => event.eventId));
    expect(result.effect).toBeNull();
    expect(harness.stub.modelRequests).toHaveLength(0);
  }, 20_000);
});
