import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';
import { createPersistedRuntimeHarness } from '../../../fixtures/cognitive-runtime/persisted-runtime-harness';

let harness: Awaited<ReturnType<typeof createPersistedRuntimeHarness>>;
beforeAll(async () => {
  harness = await createPersistedRuntimeHarness();
}, 30_000);
afterAll(async () => {
  await harness?.close();
});

function expectSystem1Goal(goal: string) {
  expect(harness.stub.requests.length).toBeGreaterThan(0);
  for (const request of harness.stub.requests) expect(request.state.goal).toBe(goal);
}

describe('CRP-25 persisted conversations with real Jev and generative HTTP protocols', () => {
  for (const strategy of Object.values(ExecutionStrategy)) {
    test(`${strategy} persists configuration, executes exactly one typed tool effect and saves its result`, async () => {
      const result = await harness.run({ strategy });
      expect(result.storedAgent.executionStrategy).toBe(strategy);
      expect(result.storedAgent.decisionModelId).toBeTruthy();
      expect(result.effect).toEqual({ enabled: true, count: 2 });
      expect(result.toolEffects).toBe(1);
      expect(result.assistant?.streamParts?.filter((part) => part.type === 'tool-result')).toEqual([
        expect.objectContaining({
          toolName: 'record_status',
          output: {
            status: 'fixture-effect-recorded',
            enabled: true,
            count: 2,
          },
        }),
      ]);
      expect(result.assistant?.lifecycleStatus).toBe('completed');
      if (strategy !== ExecutionStrategy.SYSTEM_2_ONLY) expectSystem1Goal('Record status.');
      if (strategy === ExecutionStrategy.SYSTEM_1_FIRST) {
        expect(harness.stub.modelRequests).toHaveLength(0);
        expect(harness.stub.requests.at(-1)?.state.artifacts?.some((artifact) => artifact.summary.includes('fixture-effect-recorded'))).toBe(true);
      } else {
        expect(harness.stub.modelRequests).toHaveLength(2);
        expect(result.assistant?.content).toBe('Local model completed the task.');
        expect(harness.stub.requests.length > 0).toBe(strategy === ExecutionStrategy.SYSTEM_2_FIRST);
      }
    }, 20_000);
  }

  test('S1 selects a tool, S2 fills open content, execution returns to S1 and persistence correlates the result', async () => {
    const result = await harness.run({
      strategy: ExecutionStrategy.SYSTEM_1_FIRST,
      openContent: true,
    });
    expectSystem1Goal('Write a report and record status.');
    expect(result.effect).toEqual({
      enabled: true,
      count: 2,
      note: 'Local model wrote this report.',
    });
    expect(result.toolEffects).toBe(1);
    expect(harness.stub.modelRequests).toHaveLength(1);
    expect(harness.stub.modelRequests[0].tool_choice).toEqual({
      type: 'function',
      function: { name: 'record_status' },
    });
    expect(harness.stub.requests.at(-1)?.state.artifacts?.some((artifact) => artifact.summary.includes('Local model wrote this report.'))).toBe(true);
    const toolCall = result.assistant?.streamParts?.find((part) => part.type === 'tool-call');
    const toolResult = result.assistant?.streamParts?.find((part) => part.type === 'tool-result');
    expect(toolCall && 'toolCallId' in toolCall ? toolCall.toolCallId : undefined).toBe(
      toolResult && 'toolCallId' in toolResult ? toolResult.toolCallId : null,
    );
    expect(result.assistant?.lifecycleStatus).toBe('completed');
  }, 20_000);

  for (const decision of [{ status: 503 }, { confidence: 0.1 }, { delayMs: 250 }]) {
    test(`safe generative fallback for ${JSON.stringify(decision)} persists final answer`, async () => {
      const result = await harness.run({
        strategy: ExecutionStrategy.SYSTEM_1_FIRST,
        decision,
      });
      expect(result.assistant?.content).toBe('Local model completed the task.');
      expect(result.assistant?.lifecycleStatus).toBe('completed');
      expect(result.effect).toEqual({ enabled: true, count: 2 });
      expect(result.toolEffects).toBe(1);
      expect(harness.stub.modelRequests).toHaveLength(2);
    }, 20_000);
  }

  test('permission revoked during HTTP inference prevents stale tool execution and persists fallback', async () => {
    const result = await harness.run({
      strategy: ExecutionStrategy.SYSTEM_1_FIRST,
      revokeDuringDecision: true,
    });
    expect(result.effect).toBeNull();
    expect(result.toolEffects).toBe(0);
    expect(result.assistant?.streamParts?.some((part) => part.type === 'tool-result')).toBe(false);
    expect(result.assistant?.content).toBe('Local model completed the task.');
    expect(harness.stub.modelRequests[0].tools ?? []).toEqual([]);
  }, 20_000);
});
