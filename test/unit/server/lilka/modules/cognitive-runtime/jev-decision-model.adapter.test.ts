import { afterEach, describe, expect, mock, test } from 'bun:test';
import {
  DECISION_DOMAIN_TOOL_ARGS_CLOSED,
  DECISION_DOMAIN_TOOL_ROUTING,
  type DecisionSpace,
  ROUTING_ACTION_INVOKE_TOOL,
  ROUTING_ACTION_SYSTEM_2,
  type RuntimeStateSnapshot,
} from '@/server/lilka/cognitive-runtime/domain/types/decision.types';
import { JevDecisionModelAdapter } from '@/server/lilka/cognitive-runtime/outbound/adapters/jev-decision-model.adapter';

const state: RuntimeStateSnapshot = {
  stateVersion: 's1',
  goal: 'find file',
  availableTools: [{ name: 'grep', description: 'search' }],
  permissions: { toolUseMode: 'direct', toolPermissionCount: 1 },
};

const space: DecisionSpace = {
  domain: DECISION_DOMAIN_TOOL_ROUTING,
  candidateSetVersion: 'c1',
  questions: [
    {
      id: 'routing_action',
      instruction: 'route',
      kind: 'choice',
      options: [
        { id: ROUTING_ACTION_INVOKE_TOOL, label: 'tool', kind: 'routing_action' },
        { id: ROUTING_ACTION_SYSTEM_2, label: 's2', kind: 'routing_action' },
      ],
    },
    {
      id: 'tool_choice',
      instruction: 'pick',
      kind: 'choice',
      options: [{ id: 'tool:grep', label: 'grep', kind: 'tool', metadata: { toolName: 'grep' } }],
    },
  ],
};

describe('JevDecisionModelAdapter', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  test('normalizes choice answers from System One response', async () => {
    globalThis.fetch = mock(async () =>
      Response.json({
        model: 'jev-latest',
        answers: {
          routing_action: { choice: ROUTING_ACTION_INVOKE_TOOL, confidence: 0.88, probabilities: { [ROUTING_ACTION_INVOKE_TOOL]: 0.88 } },
          tool_choice: { choice: 'tool:grep', probabilities: { 'tool:grep': 0.91 } },
        },
      }),
    ) as typeof fetch;

    const adapter = new JevDecisionModelAdapter({ warn: () => {}, error: () => {}, info: () => {}, debug: () => {} } as never);
    const result = await adapter.decide({
      domain: DECISION_DOMAIN_TOOL_ROUTING,
      state,
      space,
      apiKey: 'test-key',
    });

    expect(result.routingAction).toBe(ROUTING_ACTION_INVOKE_TOOL);
    expect(result.selectedToolName).toBe('grep');
    expect(result.confidence).toBe(0.88);
    expect(result.backend).toBe('jev');
  });

  test('throws when api key is missing', async () => {
    const prior = process.env.TYPESAFE_API_KEY;
    delete process.env.TYPESAFE_API_KEY;
    const adapter = new JevDecisionModelAdapter({ warn: () => {}, error: () => {}, info: () => {}, debug: () => {} } as never);
    await expect(adapter.decide({ domain: DECISION_DOMAIN_TOOL_ROUTING, state, space })).rejects.toThrow('jev_api_key_missing');
    if (prior) process.env.TYPESAFE_API_KEY = prior;
  });

  test('declares speculative fan-out support (jev-ultrafast: multiple conditional branches per request)', () => {
    const adapter = new JevDecisionModelAdapter({ warn: () => {}, error: () => {}, info: () => {}, debug: () => {} } as never);
    expect(adapter.supportsSpeculativeFanOut()).toBe(true);
  });

  test('maps speculative branch metadata (parentQuestionId/parentOptionId) into the TypeSafe request body', async () => {
    let capturedBody: Record<string, unknown> = {};
    globalThis.fetch = mock(async (_url: string, init?: RequestInit) => {
      capturedBody = JSON.parse(init?.body as string);
      return Response.json({ answers: { routing_action: { choice: ROUTING_ACTION_SYSTEM_2 } } });
    }) as typeof fetch;

    const speculativeSpace: DecisionSpace = {
      ...space,
      questions: [
        space.questions[0],
        { ...space.questions[1], speculative: true, parentQuestionId: 'routing_action', parentOptionId: ROUTING_ACTION_INVOKE_TOOL },
      ],
    };
    const adapter = new JevDecisionModelAdapter({ warn: () => {}, error: () => {}, info: () => {}, debug: () => {} } as never);
    await adapter.decide({ domain: DECISION_DOMAIN_TOOL_ROUTING, state, space: speculativeSpace, apiKey: 'test-key' });

    const questions = capturedBody.questions as Record<string, { speculative: boolean; parentQuestionId?: string; parentOptionId?: string }>;
    expect(questions.tool_choice.speculative).toBe(true);
    expect(questions.tool_choice.parentQuestionId).toBe('routing_action');
    expect(questions.tool_choice.parentOptionId).toBe(ROUTING_ACTION_INVOKE_TOOL);
  });

  test('discards a speculatively-answered branch whose parent option was not the one materialized', async () => {
    globalThis.fetch = mock(async () =>
      Response.json({
        answers: {
          // Backend evaluated both conditional branches in one request (fan-out), but
          // routing_action resolved to SYSTEM_2 — the tool_choice branch must be discarded.
          routing_action: { choice: ROUTING_ACTION_SYSTEM_2, confidence: 0.6 },
          tool_choice: { choice: 'tool:grep', probabilities: { 'tool:grep': 0.91 } },
        },
      }),
    ) as typeof fetch;

    const speculativeSpace: DecisionSpace = {
      ...space,
      questions: [
        space.questions[0],
        { ...space.questions[1], speculative: true, parentQuestionId: 'routing_action', parentOptionId: ROUTING_ACTION_INVOKE_TOOL },
      ],
    };
    const adapter = new JevDecisionModelAdapter({ warn: () => {}, error: () => {}, info: () => {}, debug: () => {} } as never);
    const result = await adapter.decide({ domain: DECISION_DOMAIN_TOOL_ROUTING, state, space: speculativeSpace, apiKey: 'test-key' });

    expect(result.routingAction).toBe(ROUTING_ACTION_SYSTEM_2);
    expect(result.selectedToolName).toBeUndefined();
    expect(result.selections.some((item) => item.questionId === 'tool_choice')).toBe(false);
    expect(result.fanOutUsed).toBe(true);
  });

  test('normalizes multi-question closed-argument answers into closedArgs, excluding escalated params', async () => {
    const closedArgsSpace: DecisionSpace = {
      domain: DECISION_DOMAIN_TOOL_ARGS_CLOSED,
      candidateSetVersion: 'c2',
      questions: [
        {
          id: 'arg:directory',
          instruction: 'pick directory',
          kind: 'choice',
          options: [
            { id: 'value:src', label: 'src', kind: 'arg_value' },
            { id: ROUTING_ACTION_SYSTEM_2, label: 's2', kind: 'escalation' },
          ],
        },
        {
          id: 'arg:recursive',
          instruction: 'pick recursive flag',
          kind: 'choice',
          options: [
            { id: 'value:true', label: 'true', kind: 'arg_value' },
            { id: ROUTING_ACTION_SYSTEM_2, label: 's2', kind: 'escalation' },
          ],
        },
      ],
    };
    globalThis.fetch = mock(async () =>
      Response.json({
        answers: {
          'arg:directory': { choice: 'value:src' },
          'arg:recursive': { choice: ROUTING_ACTION_SYSTEM_2 },
        },
      }),
    ) as typeof fetch;

    const adapter = new JevDecisionModelAdapter({ warn: () => {}, error: () => {}, info: () => {}, debug: () => {} } as never);
    const result = await adapter.decide({ domain: DECISION_DOMAIN_TOOL_ARGS_CLOSED, state, space: closedArgsSpace, apiKey: 'test-key' });

    expect(result.closedArgs).toEqual({ directory: 'src' });
  });

  test('throws on a malformed System One response (answers is not an object)', async () => {
    globalThis.fetch = mock(async () => Response.json({ model: 'jev-latest', answers: 'not-an-object' })) as typeof fetch;

    const adapter = new JevDecisionModelAdapter({ warn: () => {}, error: () => {}, info: () => {}, debug: () => {} } as never);
    await expect(adapter.decide({ domain: DECISION_DOMAIN_TOOL_ROUTING, state, space, apiKey: 'test-key' })).rejects.toThrow('jev_malformed_response');
  });

  test('throws jev_http_<status> for a non-2xx HTTP response', async () => {
    globalThis.fetch = mock(async () => new Response('server error', { status: 503 })) as typeof fetch;

    const adapter = new JevDecisionModelAdapter({ warn: () => {}, error: () => {}, info: () => {}, debug: () => {} } as never);
    await expect(adapter.decide({ domain: DECISION_DOMAIN_TOOL_ROUTING, state, space, apiKey: 'test-key' })).rejects.toThrow('jev_http_503');
  });

  test('throws jev_timeout when the request aborts past the configured deadline', async () => {
    globalThis.fetch = mock(
      (_url: string, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('The operation was aborted', 'AbortError')));
        }),
    ) as typeof fetch;

    const adapter = new JevDecisionModelAdapter({ warn: () => {}, error: () => {}, info: () => {}, debug: () => {} } as never);
    await expect(adapter.decide({ domain: DECISION_DOMAIN_TOOL_ROUTING, state, space, apiKey: 'test-key', timeoutMs: 10 })).rejects.toThrow('jev_timeout');
  });
});
