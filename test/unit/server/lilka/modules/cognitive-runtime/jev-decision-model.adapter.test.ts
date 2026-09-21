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
        {
          id: ROUTING_ACTION_INVOKE_TOOL,
          label: 'tool',
          kind: 'routing_action',
        },
        { id: ROUTING_ACTION_SYSTEM_2, label: 's2', kind: 'routing_action' },
      ],
    },
    {
      id: 'tool_choice',
      instruction: 'pick',
      kind: 'choice',
      options: [
        {
          id: 'tool:grep',
          label: 'grep',
          kind: 'tool',
          metadata: {
            toolName: 'grep',
            description: 'Search file contents without modifying them',
          },
        },
      ],
    },
  ],
};

describe('JevDecisionModelAdapter', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  test('Laya aliases opaque candidate IDs and puts semantic goal first without losing normalized identities', async () => {
    const first = 'proposal:mcp:11111111-1111-4111-8111-111111111111:read_identity';
    const second = 'proposal:mcp:11111111-1111-4111-8111-111111111111:read_tickets';
    let wire: any;
    globalThis.fetch = mock(async (_url: string, init?: RequestInit) => {
      wire = JSON.parse(String(init?.body));
      return Response.json({
        answers: {
          select: {
            type: 'choice',
            choice: 'option_1',
            probabilities: { option_0: 0.1, option_1: 0.9 },
            confidence: 0.5,
          },
        },
      });
    }) as typeof fetch;
    const result = await new JevDecisionModelAdapter({
      warn() {},
    } as never).decide({
      domain: 'tool_routing',
      state,
      backendConfig: {
        backend: 'laya',
        endpoint: 'http://127.0.0.1:1235/v1/systemone',
      },
      space: {
        domain: 'tool_routing',
        candidateSetVersion: 'current',
        questions: [
          {
            id: 'select',
            kind: 'choice',
            instruction: 'Select next action',
            options: [
              { id: first, kind: 'capability', label: 'Read current identity' },
              { id: second, kind: 'capability', label: 'Read Jira tickets' },
            ],
          },
        ],
      },
    });
    expect(wire.state).toEqual({ goal: 'find file', observations: [] });
    expect(wire.questions.select.criteria).toEqual({
      option_0: 'Read current identity',
      option_1: 'Read Jira tickets',
    });
    expect(result.answers).toEqual([
      {
        questionId: 'select',
        kind: 'choice',
        selectedId: second,
        probabilities: { [first]: 0.1, [second]: 0.9 },
        confidence: 0.5,
      },
    ]);
  });

  test('preserves choice, score, and noul wire kinds and normalizes one typed batch', async () => {
    let body: Record<string, unknown> | undefined;
    globalThis.fetch = mock(async (_url: string, init?: RequestInit) => {
      body = JSON.parse(String(init?.body));
      return Response.json({
        model: 'laya-rl-agent',
        answers: {
          choice: {
            type: 'choice',
            choice: 'a',
            probabilities: { a: 0.8, b: 0.2 },
            confidence: 0.7,
          },
          score: {
            type: 'score',
            score: 1.6,
            legend: { '0': 'Low', '1': 'Medium', '2': 'High' },
            probabilities: { '0': 0.1, '1': 0.2, '2': 0.7 },
            confidence: 0.6,
          },
          noul: { type: 'noul', noul: 0.75, confidence: 0.75 },
        },
      });
    }) as typeof fetch;
    const adapter = new JevDecisionModelAdapter({ warn() {} } as never);
    const result = await adapter.decide({
      domain: 'knowledge_gate',
      state,
      space: {
        domain: 'knowledge_gate',
        candidateSetVersion: 'typed',
        questions: [
          {
            id: 'choice',
            kind: 'choice',
            instruction: 'Choose',
            options: [
              { id: 'a', label: 'A', kind: 'item' },
              { id: 'b', label: 'B', kind: 'item' },
            ],
          },
          {
            id: 'score',
            kind: 'score',
            instruction: 'Score',
            levels: [
              { id: 'low', label: 'Low', value: 1 },
              { id: 'medium', label: 'Medium', value: 2 },
              { id: 'high', label: 'High', value: 3 },
            ],
          },
          {
            id: 'noul',
            kind: 'noul',
            instruction: 'Evaluate',
            proposition: 'Relevant',
            criteria: { false: 'No', true: 'Yes' },
          },
        ],
      },
      backendConfig: {
        backend: 'laya',
        endpoint: 'http://127.0.0.1:1235/v1/systemone',
      },
    });

    expect((body?.questions as Record<string, { type: string }>).choice.type).toBe('choice');
    expect((body?.questions as Record<string, { type: string }>).score.type).toBe('score');
    expect((body?.questions as Record<string, { type: string }>).noul.type).toBe('noul');
    expect(result.answers).toEqual([
      {
        questionId: 'choice',
        kind: 'choice',
        selectedId: 'a',
        probabilities: { a: 0.8, b: 0.2 },
        confidence: 0.7,
      },
      {
        questionId: 'score',
        kind: 'score',
        expected: 0.1 * 1 + 0.2 * 2 + 0.7 * 3,
        legend: [
          { id: 'low', label: 'Low', value: 1 },
          { id: 'medium', label: 'Medium', value: 2 },
          { id: 'high', label: 'High', value: 3 },
        ],
        probabilities: { low: 0.1, medium: 0.2, high: 0.7 },
        confidence: 0.6,
      },
      {
        questionId: 'noul',
        kind: 'noul',
        probabilityTrue: 0.75,
        confidence: 0.75,
      },
    ]);
  });

  test('rejects wrong kinds, invalid distributions, legends, and bounds', async () => {
    const adapter = new JevDecisionModelAdapter({ warn() {} } as never);
    const scoreSpace: DecisionSpace = {
      domain: 'knowledge_gate',
      candidateSetVersion: 'score',
      questions: [
        {
          id: 'score',
          kind: 'score',
          instruction: 'Score',
          levels: [
            { id: 'low', label: 'Low', value: 1 },
            { id: 'high', label: 'High', value: 2 },
          ],
        },
      ],
    };
    const invalidAnswers = [
      {
        type: 'choice',
        score: 0.5,
        legend: { '0': 'Low', '1': 'High' },
        probabilities: { '0': 0.5, '1': 0.5 },
      },
      {
        type: 'score',
        score: 0.5,
        legend: { '0': 'Low', '1': 'High' },
        probabilities: { '0': 0.8, '1': 0.8 },
      },
      {
        type: 'score',
        score: 0.5,
        legend: { '0': 'Wrong', '1': 'High' },
        probabilities: { '0': 0.5, '1': 0.5 },
      },
      {
        type: 'score',
        score: 4,
        legend: { '0': 'Low', '1': 'High' },
        probabilities: { '0': 0.5, '1': 0.5 },
      },
      {
        type: 'score',
        score: 0.5,
        legend: { '0': 'Low', '1': 'High' },
        probabilities: { '0': 0.1, '1': 0.9 },
      },
    ];
    for (const invalid of invalidAnswers) {
      globalThis.fetch = mock(async () => Response.json({ answers: { score: invalid } })) as typeof fetch;
      await expect(
        adapter.decide({
          domain: 'knowledge_gate',
          state,
          space: scoreSpace,
          backendConfig: {
            backend: 'laya',
            endpoint: 'http://127.0.0.1:1235/v1/systemone',
          },
        }),
      ).rejects.toThrow(/decision_/);
    }
  });

  test('normalizes choice answers from System One response', async () => {
    globalThis.fetch = mock(async () =>
      Response.json({
        model: 'jev-latest',
        answers: {
          routing_action: {
            choice: ROUTING_ACTION_INVOKE_TOOL,
            confidence: 0.88,
            probabilities: { [ROUTING_ACTION_INVOKE_TOOL]: 0.88 },
          },
          tool_choice: {
            choice: 'tool:grep',
            probabilities: { 'tool:grep': 0.91 },
          },
        },
      }),
    ) as typeof fetch;

    const adapter = new JevDecisionModelAdapter({
      warn: () => {},
      error: () => {},
      info: () => {},
      debug: () => {},
    } as never);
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
    const adapter = new JevDecisionModelAdapter({
      warn: () => {},
      error: () => {},
      info: () => {},
      debug: () => {},
    } as never);
    await expect(adapter.decide({ domain: DECISION_DOMAIN_TOOL_ROUTING, state, space })).rejects.toThrow('jev_api_key_missing');
    if (prior) process.env.TYPESAFE_API_KEY = prior;
  });

  test('calls a loopback Laya endpoint without credentials and preserves Laya provenance', async () => {
    let capturedUrl = '';
    let capturedHeaders: HeadersInit | undefined;
    globalThis.fetch = mock(async (url: string, init?: RequestInit) => {
      capturedUrl = url;
      capturedHeaders = init?.headers;
      return Response.json({
        model: 'laya-rl-agent',
        answers: {
          routing_action: {
            choice: ROUTING_ACTION_SYSTEM_2,
            probabilities: { [ROUTING_ACTION_SYSTEM_2]: 0.74 },
          },
        },
      });
    }) as typeof fetch;

    const adapter = new JevDecisionModelAdapter({ warn() {} } as never);
    const result = await adapter.decide({
      domain: DECISION_DOMAIN_TOOL_ROUTING,
      state,
      space,
      backendConfig: {
        backend: 'laya',
        endpoint: 'http://127.0.0.1:1235/v1/systemone',
      },
      externalModelId: 'laya-rl-agent',
    });

    expect(capturedUrl).toBe('http://127.0.0.1:1235/v1/systemone');
    expect(capturedHeaders).not.toHaveProperty('authorization');
    expect(result.backend).toBe('laya');
    expect(result.operationalResult?.engine).toEqual({
      kind: 'decision',
      provider: 'laya',
      model: 'laya-rl-agent',
    });
  });

  test('rejects an unauthenticated non-loopback Laya endpoint before fetch', async () => {
    const request = mock(async () => Response.json({})) as typeof fetch;
    globalThis.fetch = request;
    const adapter = new JevDecisionModelAdapter({ warn() {} } as never);

    await expect(
      adapter.decide({
        domain: DECISION_DOMAIN_TOOL_ROUTING,
        state,
        space,
        backendConfig: {
          backend: 'laya',
          endpoint: 'https://example.com/v1/systemone',
        },
      }),
    ).rejects.toThrow('laya_endpoint_must_be_loopback');
    expect(request).not.toHaveBeenCalled();
  });

  test('uses Laya-specific transport errors for local HTTP and timeout failures', async () => {
    const adapter = new JevDecisionModelAdapter({ warn() {} } as never);
    globalThis.fetch = mock(async () => new Response('', { status: 503 })) as typeof fetch;
    await expect(
      adapter.decide({
        domain: DECISION_DOMAIN_TOOL_ROUTING,
        state,
        space,
        backendConfig: {
          backend: 'laya',
          endpoint: 'http://127.0.0.1:1235/v1/systemone',
        },
      }),
    ).rejects.toThrow('laya_http_503');

    globalThis.fetch = mock((_url: string, init?: RequestInit) => {
      return new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError'))));
    }) as typeof fetch;
    await expect(
      adapter.decide({
        domain: DECISION_DOMAIN_TOOL_ROUTING,
        state,
        space,
        timeoutMs: 10,
        backendConfig: {
          backend: 'laya',
          endpoint: 'http://127.0.0.1:1235/v1/systemone',
        },
      }),
    ).rejects.toThrow('laya_timeout');
  });

  test('a tool selector does not invent a routing action when a different engine owns the loop', async () => {
    globalThis.fetch = mock(async () =>
      Response.json({
        answers: { tool_choice: { choice: 'tool:grep', confidence: 0.9 } },
      }),
    ) as typeof fetch;
    const adapter = new JevDecisionModelAdapter({ warn() {} } as never);
    const result = await adapter.decide({
      domain: DECISION_DOMAIN_TOOL_ROUTING,
      state,
      space: { ...space, questions: [space.questions[1]] },
      apiKey: 'test-key',
    });
    expect(result.routingAction).toBeUndefined();
    expect(result.selections).toEqual([
      {
        questionId: 'tool_choice',
        candidateId: 'tool:grep',
        label: 'grep',
        probability: undefined,
        confidence: 0.9,
      },
    ]);
  });

  test('declares speculative fan-out support (jev-ultrafast: multiple conditional branches per request)', () => {
    const adapter = new JevDecisionModelAdapter({
      warn: () => {},
      error: () => {},
      info: () => {},
      debug: () => {},
    } as never);
    expect(adapter.supportsSpeculativeFanOut()).toBe(true);
  });

  test('sends the documented instructions/criteria wire shape and keeps conditional metadata local', async () => {
    let capturedBody: Record<string, unknown> = {};
    globalThis.fetch = mock(async (_url: string, init?: RequestInit) => {
      capturedBody = JSON.parse(init?.body as string);
      return Response.json({
        answers: { routing_action: { choice: ROUTING_ACTION_SYSTEM_2 } },
      });
    }) as typeof fetch;

    const speculativeSpace: DecisionSpace = {
      ...space,
      questions: [
        space.questions[0],
        {
          ...space.questions[1],
          speculative: true,
          parentQuestionId: 'routing_action',
          parentOptionId: ROUTING_ACTION_INVOKE_TOOL,
        },
      ],
    };
    const adapter = new JevDecisionModelAdapter({
      warn: () => {},
      error: () => {},
      info: () => {},
      debug: () => {},
    } as never);
    await adapter.decide({
      domain: DECISION_DOMAIN_TOOL_ROUTING,
      state,
      space: speculativeSpace,
      apiKey: 'test-key',
    });

    const questions = capturedBody.questions as Record<
      string,
      {
        speculative: boolean;
        parentQuestionId?: string;
        parentOptionId?: string;
      }
    >;
    expect(questions.tool_choice).toEqual({
      type: 'choice',
      instructions: speculativeSpace.questions[1].instruction,
      criteria: {
        'tool:grep': 'grep. description: Search file contents without modifying them',
      },
    });
  });

  test('keeps duplicate display labels distinct through runtime-owned ids and semantic metadata', async () => {
    let capturedBody: Record<string, unknown> = {};
    globalThis.fetch = mock(async (_url: string, init?: RequestInit) => {
      capturedBody = JSON.parse(init?.body as string);
      return Response.json({
        answers: { tool_choice: { choice: 'tool:read_log' } },
      });
    }) as typeof fetch;
    const adapter = new JevDecisionModelAdapter({ warn() {} } as never);
    await adapter.decide({
      domain: DECISION_DOMAIN_TOOL_ROUTING,
      state,
      space: {
        ...space,
        questions: [
          {
            ...space.questions[1],
            options: [
              {
                id: 'tool:read_log',
                label: 'Read',
                kind: 'tool',
                metadata: { description: 'Read diagnostic logs' },
              },
              {
                id: 'tool:read_file',
                label: 'Read',
                kind: 'tool',
                metadata: { description: 'Read a workspace file' },
              },
            ],
          },
        ],
      },
      apiKey: 'test-key',
    });

    expect((capturedBody.questions as Record<string, { criteria: Record<string, string> }>).tool_choice.criteria).toEqual({
      'tool:read_log': 'Read. description: Read diagnostic logs',
      'tool:read_file': 'Read. description: Read a workspace file',
    });
  });

  test('discards a speculatively-answered branch whose parent option was not the one materialized', async () => {
    globalThis.fetch = mock(async () =>
      Response.json({
        answers: {
          // Backend evaluated both conditional branches in one request (fan-out), but
          // routing_action resolved to SYSTEM_2 — the tool_choice branch must be discarded.
          routing_action: { choice: ROUTING_ACTION_SYSTEM_2, confidence: 0.6 },
          tool_choice: {
            choice: 'tool:grep',
            probabilities: { 'tool:grep': 0.91 },
          },
        },
      }),
    ) as typeof fetch;

    const speculativeSpace: DecisionSpace = {
      ...space,
      questions: [
        space.questions[0],
        {
          ...space.questions[1],
          speculative: true,
          parentQuestionId: 'routing_action',
          parentOptionId: ROUTING_ACTION_INVOKE_TOOL,
        },
      ],
    };
    const adapter = new JevDecisionModelAdapter({
      warn: () => {},
      error: () => {},
      info: () => {},
      debug: () => {},
    } as never);
    const result = await adapter.decide({
      domain: DECISION_DOMAIN_TOOL_ROUTING,
      state,
      space: speculativeSpace,
      apiKey: 'test-key',
    });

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

    const adapter = new JevDecisionModelAdapter({
      warn: () => {},
      error: () => {},
      info: () => {},
      debug: () => {},
    } as never);
    const result = await adapter.decide({
      domain: DECISION_DOMAIN_TOOL_ARGS_CLOSED,
      state,
      space: closedArgsSpace,
      apiKey: 'test-key',
    });

    expect(result.closedArgs).toEqual({ directory: 'src' });
  });

  test('throws on a malformed System One response (answers is not an object)', async () => {
    globalThis.fetch = mock(async () => Response.json({ model: 'jev-latest', answers: 'not-an-object' })) as typeof fetch;

    const adapter = new JevDecisionModelAdapter({
      warn: () => {},
      error: () => {},
      info: () => {},
      debug: () => {},
    } as never);
    await expect(
      adapter.decide({
        domain: DECISION_DOMAIN_TOOL_ROUTING,
        state,
        space,
        apiKey: 'test-key',
      }),
    ).rejects.toThrow('jev_malformed_response');
  });

  test('throws jev_http_<status> for a non-2xx HTTP response', async () => {
    globalThis.fetch = mock(async () => new Response('server error', { status: 503 })) as typeof fetch;

    const adapter = new JevDecisionModelAdapter({
      warn: () => {},
      error: () => {},
      info: () => {},
      debug: () => {},
    } as never);
    await expect(
      adapter.decide({
        domain: DECISION_DOMAIN_TOOL_ROUTING,
        state,
        space,
        apiKey: 'test-key',
      }),
    ).rejects.toThrow('jev_http_503');
  });

  test('throws jev_timeout when the request aborts past the configured deadline', async () => {
    globalThis.fetch = mock(
      (_url: string, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('The operation was aborted', 'AbortError')));
        }),
    ) as typeof fetch;

    const adapter = new JevDecisionModelAdapter({
      warn: () => {},
      error: () => {},
      info: () => {},
      debug: () => {},
    } as never);
    await expect(
      adapter.decide({
        domain: DECISION_DOMAIN_TOOL_ROUTING,
        state,
        space,
        apiKey: 'test-key',
        timeoutMs: 10,
      }),
    ).rejects.toThrow('jev_timeout');
  });
  test('non-routing decisions preserve candidate JSON types, full state, and minimum accepted confidence', async () => {
    let body: Record<string, unknown> | undefined;
    globalThis.fetch = mock(async (_url: string, init?: RequestInit) => {
      body = JSON.parse(String(init?.body));
      return Response.json({
        answers: {
          'arg:flag': { choice: 'value:true', confidence: 0.92 },
          'arg:count': { choice: 'value:2', confidence: 0.81 },
          'arg:empty': { choice: 'value:null', confidence: 0.99 },
        },
      });
    }) as typeof fetch;
    const runtimeState = {
      ...state,
      artifacts: [{ kind: 'tool-result', summary: 'previous result' }],
      constraints: { allowCompletion: true },
    };
    const argsSpace: DecisionSpace = {
      domain: DECISION_DOMAIN_TOOL_ARGS_CLOSED,
      candidateSetVersion: 'typed',
      questions: Object.entries({ flag: true, count: 2, empty: null }).map(([name, value]) => ({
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
    const adapter = new JevDecisionModelAdapter({ warn: () => {} } as never);
    const result = await adapter.decide({
      domain: DECISION_DOMAIN_TOOL_ARGS_CLOSED,
      state: runtimeState,
      space: argsSpace,
      apiKey: 'fake-test-key',
    });
    expect(result.closedArgs).toEqual({ flag: true, count: 2, empty: null });
    expect(result.confidence).toBe(0.81);
    expect(body?.state).toEqual(runtimeState);
  });

  test('caller cancellation aborts the HTTP request after it has started', async () => {
    const controller = new AbortController();
    let requestSignal: AbortSignal | null | undefined;
    globalThis.fetch = mock(async (_url: string, init?: RequestInit) => {
      requestSignal = init?.signal;
      const result = new Promise<Response>((_resolve, reject) =>
        init?.signal?.addEventListener('abort', () => reject(new DOMException('cancelled', 'AbortError')), { once: true }),
      );
      controller.abort();
      return result;
    }) as typeof fetch;
    const adapter = new JevDecisionModelAdapter({ warn: () => {} } as never);
    await expect(
      adapter.decide({
        domain: DECISION_DOMAIN_TOOL_ROUTING,
        state,
        space,
        apiKey: 'fake-test-key',
        abortSignal: controller.signal,
      }),
    ).rejects.toThrow('decision_aborted');
    expect(requestSignal?.aborted).toBe(true);
  });
});

describe('COMP-03/04 Jev operational meaning', () => {
  test('probability is not invented confidence and exclusive alternatives remain one decision', async () => {
    globalThis.fetch = mock(async () =>
      Response.json({
        model: 'jev-latest',
        answers: {
          tool_choice: {
            choice: 'tool:grep',
            probabilities: { 'tool:grep': 0.55, other: 0.45 },
          },
        },
      }),
    ) as typeof fetch;
    const result = await new JevDecisionModelAdapter({
      warn() {},
    } as never).decide({
      domain: DECISION_DOMAIN_TOOL_ROUTING,
      state,
      space: { ...space, questions: [space.questions[1]] },
      apiKey: 'fixture',
    });
    expect(result.confidence).toBeUndefined();
    expect(result.selections).toHaveLength(1);
    expect(result.selections[0].probability).toBe(0.55);
    expect(result.operationalResult?.engine).toEqual({
      kind: 'decision',
      provider: 'jev',
      model: 'jev-latest',
    });
    expect(result.operationalResult?.outcomes[0]).toMatchObject({
      kind: 'decision',
      selectedCandidateId: 'tool:grep',
      criteria: space.questions[1].instruction,
      candidates: [{ id: 'tool:grep', description: 'grep' }],
      measures: {
        probability: {
          value: 0.55,
          meaning: 'exclusive_candidate_probability',
        },
      },
    });
    expect(result.operationalResult?.outcomes[0]).not.toHaveProperty('measures.confidence');
  });

  test('missing or invented decisions abstain instead of granting generation', async () => {
    globalThis.fetch = mock(async () =>
      Response.json({
        answers: {
          tool_choice: { choice: 'run_privileged_command', confidence: 1 },
        },
      }),
    ) as typeof fetch;
    const result = await new JevDecisionModelAdapter({
      warn() {},
    } as never).decide({
      domain: DECISION_DOMAIN_TOOL_ROUTING,
      state,
      space,
      apiKey: 'fixture',
    });
    expect(result.routingAction).toBeUndefined();
    expect(result.selectedToolName).toBeUndefined();
    expect(result.selections).toEqual([]);
    expect(result.operationalResult?.outcomes).toEqual([
      {
        kind: 'conclusion',
        id: 'routing_action',
        status: 'abstained',
        reason: 'missing_answer',
      },
      {
        kind: 'conclusion',
        id: 'tool_choice',
        status: 'invalid',
        reason: 'candidate_not_in_space',
      },
    ]);
  });
});
