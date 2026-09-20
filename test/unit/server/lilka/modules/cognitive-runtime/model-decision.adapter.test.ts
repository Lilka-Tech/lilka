import { describe, expect, test } from 'bun:test';
import type { LanguageModelV3CallOptions } from '@ai-sdk/provider';
import { MockLanguageModelV3 } from 'ai/test';
import { DecisionValidationService } from '@/server/lilka/cognitive-runtime/domain/services/decision-validation.service';
import type { DecisionDomain, DecisionRequest, RuntimeStateSnapshot } from '@/server/lilka/cognitive-runtime/domain/types/decision.types';
import { ModelDecisionAdapter, modelDecisionContext } from '@/server/lilka/cognitive-runtime/outbound/adapters/model-decision.adapter';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import type { AiModelConfig } from '@/server/shared/types/ai-provider.type';

const configuredModel = {
  id: 'configured-model',
  name: 'configured-selector',
  provider: {
    name: 'existing-provider',
    baseUrl: 'http://local.test/v1',
    apiKey: 'private-provider-token',
    authFields: [],
  },
} as unknown as ModelEntity;

function request(): DecisionRequest {
  return {
    domain: 'tool_routing',
    timeoutMs: 1_000,
    state: {
      stateVersion: 'state-1',
      goal: 'Record the deployment status.',
      agentId: 'agent-1',
      availableTools: [
        {
          name: 'record_status',
          description: 'Record the current deployment status',
        },
        { name: 'unrelated', description: 'PRIVATE OTHER TOOL' },
      ],
      availableAgents: [{ agentId: 'other-agent' as never, name: 'PRIVATE OTHER AGENT' }],
      permissions: { toolUseMode: 'allowed', toolPermissionCount: 1 },
      constraints: { allowCompletion: false },
      artifacts: [
        { kind: 'system', summary: 'PRIVATE FULL SYSTEM PROMPT' },
        { kind: 'user', summary: 'PRIVATE FULL CONVERSATION' },
        { kind: 'tool', summary: 'Previous effect completed' },
      ],
    },
    space: {
      domain: 'tool_routing',
      candidateSetVersion: 'candidates-1',
      questions: [
        {
          id: 'routing_action',
          instruction: 'Choose the next operation',
          kind: 'choice',
          options: [
            { id: 'INVOKE_TOOL', label: 'Use a tool', kind: 'action' },
            { id: 'DONE', label: 'Complete', kind: 'action' },
          ],
        },
        {
          id: 'tool_choice',
          instruction: 'Choose the tool',
          kind: 'choice',
          parentQuestionId: 'routing_action',
          parentOptionId: 'INVOKE_TOOL',
          options: [
            {
              id: 'tool:record_status',
              label: 'Record status',
              kind: 'tool',
              metadata: { toolName: 'record_status' },
            },
          ],
        },
      ],
    },
    backendConfig: { secret: 'PRIVATE BACKEND CONFIG' },
    apiKey: 'PRIVATE DECISION TOKEN',
  };
}

const validChoices = [
  { questionId: 'routing_action', candidateId: 'INVOKE_TOOL' },
  { questionId: 'tool_choice', candidateId: 'tool:record_status' },
];

function harness(output: string | ((options: LanguageModelV3CallOptions) => Promise<string>)) {
  const calls: LanguageModelV3CallOptions[] = [];
  const resolutions: AiModelConfig[] = [];
  const model = new MockLanguageModelV3({
    doGenerate: async (options) => {
      calls.push(options);
      const text = typeof output === 'function' ? await output(options) : output;
      return {
        content: [{ type: 'text', text }],
        finishReason: { unified: 'stop', raw: 'stop' },
        usage: {
          inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
          outputTokens: { total: 10, text: 10, reasoning: 0 },
        },
        warnings: [],
      };
    },
  });
  const adapter = new ModelDecisionAdapter(
    {
      getModelInstanceAsync: async (config) => {
        resolutions.push(config);
        return model;
      },
    },
    configuredModel,
  );
  return { adapter, calls, resolutions };
}

describe('CRU-04/05/12/13/15 model-backed closed decisions through the real AI SDK', () => {
  test('uses the configured provider, projects the operation context, and maps only authorized selections without fabricated confidence', async () => {
    const { adapter, calls, resolutions } = harness(JSON.stringify({ selections: validChoices }));
    const input = request();
    const result = await adapter.decide(input);
    expect(resolutions).toEqual([
      {
        name: configuredModel.name,
        provider: {
          ...configuredModel.provider,
          configurationRequired: undefined,
        },
      },
    ]);
    const prompt = calls[0].prompt.find((message) => message.role === 'user');
    const context = JSON.parse((prompt?.content as Array<{ text: string }>)[0].text);
    expect(context.goal).toBe(input.state.goal);
    expect(context.provenance).toEqual({
      stateVersion: 'state-1',
      candidateSetVersion: 'candidates-1',
      agentId: 'agent-1',
    });
    expect(context.constraints).toEqual({ allowCompletion: false });
    expect(context.resourceSummaries).toEqual([
      {
        name: 'record_status',
        description: 'Record the current deployment status',
      },
    ]);
    expect(context.toolResults).toEqual(['Previous effect completed']);
    expect(JSON.stringify(calls[0].prompt)).not.toContain('PRIVATE');
    expect(JSON.stringify(calls[0].prompt)).not.toContain('private-provider-token');
    expect(calls[0].tools ?? []).toEqual([]);
    expect(calls[0].temperature).toBe(0);
    expect(result.selections).toEqual([
      { ...validChoices[0], label: 'Use a tool' },
      { ...validChoices[1], label: 'Record status' },
    ]);
    expect(result.backend).toBe('model');
    expect(Object.hasOwn(result, 'confidence')).toBe(false);
    expect(result.selections.every((selection) => !Object.hasOwn(selection, 'probability'))).toBe(true);
    expect(adapter.supportsSpeculativeFanOut()).toBe(false);
    expect(result.fanOutUsed).toBe(false);
    const validated = new DecisionValidationService().validate(input.space, result, input.space.candidateSetVersion);
    expect(validated.valid).toBe(true);
    expect(validated.result?.selectedToolName).toBe('record_status');
  });

  test('accepts a single child question after the runtime resolved its parent in an earlier call', async () => {
    const { adapter } = harness(JSON.stringify({ selections: [validChoices[1]] }));
    const input = request();
    input.space.questions = [input.space.questions[1]];
    expect((await adapter.decide(input)).selections).toEqual([{ ...validChoices[1], label: 'Record status' }]);
  });

  test('does not require a child whose parent selected a different branch', async () => {
    const { adapter } = harness(
      JSON.stringify({
        selections: [{ questionId: 'routing_action', candidateId: 'DONE' }],
      }),
    );
    expect((await adapter.decide(request())).selections).toEqual([{ questionId: 'routing_action', candidateId: 'DONE', label: 'Complete' }]);
  });

  const projectionCases: Array<{
    domain: DecisionDomain;
    optionId: string;
    resources: Partial<RuntimeStateSnapshot>;
    expected: unknown[];
  }> = [
    {
      domain: 'subagent_routing',
      optionId: 'agent:authorized-child',
      resources: {
        availableAgents: [
          {
            agentId: 'authorized-child' as never,
            name: 'Reviewer',
            description: 'Review a deployment',
          },
          { agentId: 'unrelated-child' as never, name: 'PRIVATE CHILD' },
        ],
      },
      expected: [
        {
          id: 'authorized-child',
          name: 'Reviewer',
          description: 'Review a deployment',
        },
      ],
    },
    {
      domain: 'memory_routing',
      optionId: 'scope:PROJECT',
      resources: {
        memoryCandidates: [
          { scope: 'PROJECT', authorized: true, actions: ['SEARCH'] },
          { scope: 'USER', authorized: true },
          { scope: 'AGENT', authorized: false },
        ],
      },
      expected: [{ scope: 'PROJECT', authorized: true, actions: ['SEARCH'] }],
    },
    {
      domain: 'knowledge_gate',
      optionId: 'chunk:authorized-chunk',
      resources: {
        knowledgeCandidates: [
          {
            chunkId: 'authorized-chunk' as never,
            score: 0.8,
            sourceTitle: 'Deployment manual',
          },
          {
            chunkId: 'unrelated-chunk' as never,
            score: 0.9,
            sourceTitle: 'PRIVATE DOCUMENT',
          },
        ],
      },
      expected: [{ id: 'authorized-chunk', score: 0.8, title: 'Deployment manual' }],
    },
    {
      domain: 'workflow_transition',
      optionId: 'step:review',
      resources: {
        workflowTransitions: [
          {
            kind: 'CONTINUE',
            targetStepId: 'review',
            label: 'Review deployment',
          },
          { kind: 'RETRY', targetStepId: 'unrelated', label: 'PRIVATE STEP' },
        ],
      },
      expected: [
        {
          kind: 'CONTINUE',
          targetStepId: 'review',
          label: 'Review deployment',
        },
      ],
    },
  ];
  for (const scenario of projectionCases) {
    test(`${scenario.domain} receives only its authorized resource summaries`, () => {
      const input = request();
      input.domain = input.space.domain = scenario.domain;
      input.state = { ...input.state, ...scenario.resources };
      input.space.questions = [
        {
          id: 'selection',
          kind: 'choice',
          instruction: 'Select an authorized candidate',
          options: [
            {
              id: scenario.optionId,
              label: 'Authorized candidate',
              kind: 'resource',
            },
          ],
        },
      ];
      const context = modelDecisionContext(input);
      expect(context.resourceSummaries).toEqual(scenario.expected);
      expect(context.toolResults).toBeUndefined();
      expect(JSON.stringify(context)).not.toContain('PRIVATE');
    });
  }

  test('bounds tool-result summaries instead of forwarding large raw execution history', () => {
    const input = request();
    input.state.artifacts = Array.from({ length: 9 }, (_, index) => ({
      kind: 'tool',
      summary: `${index}:${'x'.repeat(3_000)}`,
    }));
    const context = modelDecisionContext(input);
    expect(context.toolResults).toHaveLength(6);
    expect(context.toolResults?.[0]).toBe(`3:${'x'.repeat(1_998)}`);
    expect(context.toolResults?.every((summary) => summary.length <= 2_000)).toBe(true);
  });

  for (const [name, output, expectedError] of [
    ['malformed JSON', 'not json', 'model_decision_malformed_response'],
    ['invented confidence', JSON.stringify({ selections: validChoices, confidence: 0.99 }), 'model_decision_malformed_response'],
    [
      'invented label',
      JSON.stringify({
        selections: [{ ...validChoices[0], label: 'Injected label' }],
      }),
      'model_decision_malformed_response',
    ],
    [
      'unknown question',
      JSON.stringify({
        selections: [{ questionId: 'made_up', candidateId: 'DONE' }],
      }),
      'model_decision_unknown_question',
    ],
    [
      'unknown candidate',
      JSON.stringify({
        selections: [{ questionId: 'routing_action', candidateId: 'DELETE_ALL' }],
      }),
      'model_decision_unknown_candidate',
    ],
    ['duplicate selection', JSON.stringify({ selections: [...validChoices, validChoices[0]] }), 'model_decision_duplicate_question'],
    ['missing active selection', JSON.stringify({ selections: [validChoices[0]] }), 'model_decision_missing_question'],
    ['missing every selection', JSON.stringify({ selections: [] }), 'model_decision_missing_question'],
    [
      'inactive branch',
      JSON.stringify({
        selections: [{ questionId: 'routing_action', candidateId: 'DONE' }, validChoices[1]],
      }),
      'model_decision_inactive_question',
    ],
  ]) {
    test(`rejects ${name} without returning an executable decision`, async () => {
      const { adapter } = harness(output);
      await expect(adapter.decide(request())).rejects.toThrow(expectedError);
      await expect(adapter.decide(request())).rejects.toMatchObject({
        code: 'invalid_decision',
      });
    });
  }

  test('preserves typed closed values through the existing runtime validator', async () => {
    const { adapter } = harness(
      JSON.stringify({
        selections: [
          { questionId: 'arg:enabled', candidateId: 'value:true' },
          { questionId: 'arg:count', candidateId: 'value:2' },
        ],
      }),
    );
    const input = request();
    input.domain = input.space.domain = 'tool_args_closed';
    input.space.questions = [
      {
        id: 'arg:enabled',
        kind: 'choice',
        instruction: 'Enabled?',
        options: [
          {
            id: 'value:true',
            label: 'true',
            kind: 'value',
            metadata: { value: true },
          },
        ],
      },
      {
        id: 'arg:count',
        kind: 'choice',
        instruction: 'Count?',
        options: [{ id: 'value:2', label: '2', kind: 'value', metadata: { value: 2 } }],
      },
    ];
    const result = await adapter.decide(input);
    expect(new DecisionValidationService().validate(input.space, result, input.space.candidateSetVersion).result?.closedArgs).toEqual({
      enabled: true,
      count: 2,
    });
  });

  test('propagates engine failure with no implicit SDK retry', async () => {
    const { adapter, calls } = harness(async () => {
      throw new Error('engine unavailable');
    });
    await expect(adapter.decide(request())).rejects.toThrow('engine unavailable');
    expect(calls).toHaveLength(1);
  });

  test('aborts active inference and does not retry after cancellation', async () => {
    let started!: () => void;
    const ready = new Promise<void>((resolve) => {
      started = resolve;
    });
    const { adapter, calls } = harness(
      (options) =>
        new Promise((_resolve, reject) => {
          started();
          options.abortSignal!.addEventListener('abort', () => reject(options.abortSignal!.reason), { once: true });
        }),
    );
    const controller = new AbortController();
    const pending = adapter.decide({
      ...request(),
      abortSignal: controller.signal,
    });
    await ready;
    controller.abort(new Error('cancelled by user'));
    await expect(pending).rejects.toThrow('cancelled by user');
    expect(calls[0].abortSignal?.aborted).toBe(true);
    expect(calls).toHaveLength(1);
  });

  test('rejects a pre-cancelled request before resolving any provider', async () => {
    const { adapter, calls, resolutions } = harness(JSON.stringify({ selections: validChoices }));
    await expect(
      adapter.decide({
        ...request(),
        abortSignal: AbortSignal.abort(new Error('already cancelled')),
      }),
    ).rejects.toThrow('already cancelled');
    expect(calls).toEqual([]);
    expect(resolutions).toEqual([]);
  });

  test('bounds even an engine that ignores cancellation and publishes no late decision', async () => {
    const { adapter, calls } = harness(() => new Promise(() => {}));
    await expect(adapter.decide({ ...request(), timeoutMs: 20 })).rejects.toThrow('decision_timeout');
    expect(calls[0].abortSignal?.aborted).toBe(true);
    expect(calls).toHaveLength(1);
  });
});
