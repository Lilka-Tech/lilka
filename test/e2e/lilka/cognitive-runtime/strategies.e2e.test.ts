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

describe.serial('CRP-25/29/37 persisted conversations with real Jev and generative HTTP protocols', () => {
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
      if (strategy === ExecutionStrategy.SYSTEM_1_FIRST || strategy === ExecutionStrategy.SYSTEM_1_ONLY) {
        expect(harness.stub.modelRequests).toHaveLength(0);
        expect(harness.stub.requests.at(-1)?.state.artifacts?.some((artifact) => artifact.summary.includes('fixture-effect-recorded'))).toBe(true);
      } else {
        expect(harness.stub.modelRequests).toHaveLength(2);
        expect(result.assistant?.content).toBe('Local model completed the task.');
        expect(harness.stub.requests.length > 0).toBe(strategy === ExecutionStrategy.SYSTEM_2_FIRST);
      }
    }, 20_000);
  }

  test('System 1 Only preserves its completed effect when the next decision fails (CRP-31/32)', async () => {
    const result = await harness.run({
      strategy: ExecutionStrategy.SYSTEM_1_ONLY,
      captureFailure: true,
      decision: {
        onRequest: (request) => {
          if (request.state.artifacts?.some((artifact) => artifact.summary.includes('fixture-effect-recorded'))) harness.stub.options.confidence = 0.1;
        },
      },
    });
    expect(result.failure).toMatchObject({ code: 'COGNITIVE_OPERATION_UNSUPPORTED' });
    expect(result.assistant?.lifecycleStatus).toBe('failed');
    expect(result.effect).toEqual({ enabled: true, count: 2 });
    expect(result.toolEffects).toBe(1);
    expect(result.assistant?.streamParts?.filter((part) => part.type === 'tool-result')).toEqual([
      expect.objectContaining({ toolName: 'record_status', output: { status: 'fixture-effect-recorded', enabled: true, count: 2 } }),
    ]);
    expect(harness.stub.modelRequests).toHaveLength(0);
  }, 20_000);

  test('System 1 Only preserves cancellation during a decision without executing a tool or System 2 (CRP-37)', async () => {
    const controller = new AbortController();
    const result = await harness.run(
      {
        strategy: ExecutionStrategy.SYSTEM_1_ONLY,
        captureFailure: true,
        decision: { onRequest: () => controller.abort(new DOMException('Cancelled by offline test', 'AbortError')) },
      },
      controller.signal,
    );
    expect(result.failure).toMatchObject({ name: 'AbortError', message: 'Cancelled by offline test' });
    expect(result.assistant?.lifecycleStatus).not.toBe('completed');
    if (result.assistant) {
      expect(result.assistant.lifecycleStatus).toBe('cancelled');
      expect(result.assistant.cancelledAt).toBeInstanceOf(Date);
    }
    expect(result.effect).toBeNull();
    expect(result.toolEffects).toBe(0);
    expect(harness.stub.modelRequests).toHaveLength(0);
  }, 20_000);

  test('System 1 Only completes a closed tool action without a configured generative model (CRP-33/34/35)', async () => {
    const result = await harness.run({ strategy: ExecutionStrategy.SYSTEM_1_ONLY, noGenerativeModel: true });
    expect(result.storedAgent.model).toBeNull();
    expect(result.storedAgent.executionSequence).toEqual([]);
    expect(result.storedAgent.executionStrategy).toBe(ExecutionStrategy.SYSTEM_1_ONLY);
    expect(result.effect).toEqual({ enabled: true, count: 2 });
    expect(result.toolEffects).toBe(1);
    expect(result.assistant?.lifecycleStatus).toBe('completed');
    expect(harness.stub.modelRequests).toHaveLength(0);
    expectSystem1Goal('Record status.');
    const actions = harness.stub.requests.flatMap((request) =>
      request.questions.routing_action ? [Object.keys(request.questions.routing_action.criteria)] : [],
    );
    expect(actions[0]).toContain('INVOKE_TOOL');
    expect(actions[0]).toContain('DONE'); // Explicit composition can conclude with a structured no-action result.
    expect(actions.at(-1)).toContain('DONE');
    for (const options of actions) expect(options).not.toContain('SYSTEM_2');
    expect(result.assistant?.streamParts?.filter((part) => part.type === 'tool-result')).toEqual([
      expect.objectContaining({ toolName: 'record_status', output: { status: 'fixture-effect-recorded', enabled: true, count: 2 } }),
    ]);
  }, 20_000);

  for (const scenario of [
    { name: 'required open content', openContent: true },
    { name: 'backend HTTP 503', decision: { status: 503 } },
    { name: 'low confidence', decision: { confidence: 0.1 } },
    { name: 'decision timeout', decision: { delayMs: 250 } },
    { name: 'malformed decision', decision: { malformed: true } },
    { name: 'permission revocation during inference', revokeDuringDecision: true },
  ]) {
    test(`System 1 Only persists explicit failure for ${scenario.name}, without tool effects or System 2 (CRP-31/32/37)`, async () => {
      const result = await harness.run({ ...scenario, strategy: ExecutionStrategy.SYSTEM_1_ONLY, captureFailure: true });
      expect(result.failure).toBeInstanceOf(Error);
      expect(result.failure).toMatchObject({ code: 'COGNITIVE_OPERATION_UNSUPPORTED', message: expect.stringContaining('COGNITIVE_OPERATION_UNSUPPORTED:') });
      expect(result.assistant?.lifecycleStatus).toBe('failed');
      expect(result.assistant?.content).toContain('COGNITIVE_OPERATION_UNSUPPORTED:');
      expect(result.assistant?.failedAt).toBeInstanceOf(Date);
      expect(result.assistant?.completedAt).toBeNull();
      expect(result.effect).toBeNull();
      expect(result.toolEffects).toBe(0);
      expect(result.assistant?.streamParts?.some((part) => part.type === 'tool-result')).toBe(false);
      expect(harness.stub.modelRequests).toHaveLength(0);
      expectSystem1Goal(scenario.openContent ? 'Write a report and record status.' : 'Record status.');
      for (const request of harness.stub.requests) {
        if (request.questions.routing_action) expect(Object.keys(request.questions.routing_action.criteria)).not.toContain('SYSTEM_2');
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
    expect(harness.stub.modelRequests[0].tool_choice).toBe('required');
    expect(harness.stub.modelRequests[0].tools?.map((tool) => tool.function.name)).toEqual(['record_status']);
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
    expect((harness.stub.modelRequests[0].tools ?? []).map((tool) => tool.function.name)).toEqual([
      'cognitive_reasoning',
      'cognitive_generation',
      'cognitive_coding',
    ]);
  }, 20_000);
});
