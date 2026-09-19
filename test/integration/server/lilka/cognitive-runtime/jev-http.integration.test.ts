import { afterEach, describe, expect, test } from 'bun:test';
import { DecisionCandidateBuilderService } from '@/server/lilka/cognitive-runtime/domain/services/decision-candidate-builder.service';
import { RuntimeStateBuilderService } from '@/server/lilka/cognitive-runtime/domain/services/runtime-state-builder.service';
import type { DecisionRequest, DecisionSpace } from '@/server/lilka/cognitive-runtime/domain/types/decision.types';
import { JevDecisionModelAdapter } from '@/server/lilka/cognitive-runtime/outbound/adapters/jev-decision-model.adapter';
import { type CognitiveHttpStub, installLocalJevTransport, startJevHttpStub } from '../../../../fixtures/cognitive-runtime/jev-http-stub';
import { createPinoLoggerMock } from '../../../../utils/logger.mock';

const state = new RuntimeStateBuilderService().build({
  goal: 'Record a typed status',
  availableTools: [{ name: 'record_status', description: 'Persist status' }],
  agent: { id: 'fixture', toolUseMode: 'direct' } as never,
  toolPermissionCount: 1,
  constraints: { allowCompletion: false },
  artifacts: [{ kind: 'context', summary: 'Offline local fixture' }],
});
const candidates = new DecisionCandidateBuilderService();
const adapter = new JevDecisionModelAdapter(createPinoLoggerMock() as never);
const request = (space: DecisionSpace): DecisionRequest => ({
  domain: space.domain,
  space,
  state,
  apiKey: 'local-fixture-key',
  externalModelId: 'jev-offline',
});
let stub: CognitiveHttpStub;
let restore: (() => void) | undefined;

function start(options: Parameters<typeof startJevHttpStub>[0] = {}) {
  stub = startJevHttpStub(options);
  restore = installLocalJevTransport(stub);
}

afterEach(async () => {
  restore?.();
  await stub?.stop();
});

describe('CRP-24 real Jev adapter over loopback HTTP', () => {
  test('serializes runtime state and conditional fan-out, then discards unselected branch', async () => {
    start({
      choose: (id) => (id === 'routing_action' ? 'SYSTEM_2' : 'tool:record_status'),
    });
    const result = await adapter.decide(request(candidates.buildToolRoutingSpace(state)));
    expect(stub.requests[0].model).toBe('jev-offline');
    expect(stub.requests[0].state).toEqual(state);
    expect(stub.requests[0].questions.tool_choice).toMatchObject({
      speculative: true,
      parentQuestionId: 'routing_action',
      parentOptionId: 'INVOKE_TOOL',
    });
    expect(stub.authorizationHeaders).toEqual(['Bearer local-fixture-key']);
    expect(result.routingAction).toBe('SYSTEM_2');
    expect(result.selectedToolName).toBeUndefined();
    expect(result.selections.map((selection) => selection.questionId)).toEqual(['routing_action']);
    expect(result.fanOutUsed).toBe(true);
  });

  test('round-trips enumerable JSON argument types without string coercion', async () => {
    start();
    const space: DecisionSpace = {
      domain: 'tool_args_closed',
      candidateSetVersion: 'typed',
      questions: Object.entries({ enabled: true, count: 2, empty: null }).map(([name, value]) => ({
        id: `arg:${name}`,
        instruction: name,
        kind: 'choice',
        options: [
          {
            id: `value:${value}`,
            label: String(value),
            kind: 'arg_value',
            metadata: { value },
          },
        ],
      })),
    };
    const result = await adapter.decide(request(space));
    expect(result.closedArgs).toEqual({ enabled: true, count: 2, empty: null });
    expect(result.confidence).toBe(0.99);
    expect(Object.keys(stub.requests[0].questions)).toEqual(['arg:enabled', 'arg:count', 'arg:empty']);
  });

  for (const [name, options, error] of [
    ['HTTP failure', { status: 503 }, 'jev_http_503'],
    ['malformed response', { malformed: true }, 'jev_malformed_response'],
    ['timeout', { delayMs: 100 }, 'jev_timeout'],
  ] as const) {
    test(`${name} propagates across the actual HTTP boundary`, async () => {
      start(options);
      await expect(
        adapter.decide({
          ...request(candidates.buildToolRoutingSpace(state)),
          timeoutMs: 25,
        }),
      ).rejects.toThrow(error);
      expect(stub.requests).toHaveLength(1);
    });
  }

  test('caller cancellation aborts an in-flight request and preserves cancellation classification', async () => {
    const controller = new AbortController();
    start({
      delayMs: 100,
      onRequest: () => controller.abort('operator cancelled'),
    });
    await expect(
      adapter.decide({
        ...request(candidates.buildToolRoutingSpace(state)),
        abortSignal: controller.signal,
      }),
    ).rejects.toThrow('decision_aborted');
    expect(stub.requests).toHaveLength(1);
  });

  test('low confidence is preserved for runtime threshold fallback', async () => {
    start({ confidence: 0.15 });
    const result = await adapter.decide(request(candidates.buildToolRoutingSpace(state)));
    expect(result.confidence).toBe(0.15);
    expect(result.backend).toBe('jev');
  });

  test('fixture guard rejects unexpected external network access', async () => {
    start();
    expect(() => fetch('https://example.com/accidental-network')).toThrow('Offline fixture blocked external request');
    expect(stub.requests).toHaveLength(0);
  });
});
