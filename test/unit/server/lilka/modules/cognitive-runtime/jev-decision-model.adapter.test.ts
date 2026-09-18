import { afterEach, describe, expect, mock, test } from 'bun:test';
import {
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
});
