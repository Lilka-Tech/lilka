import { describe, expect, test } from 'bun:test';
import {
  DECISION_DOMAIN_TOOL_ROUTING,
  type DecisionSpace,
  ROUTING_ACTION_INVOKE_TOOL,
  ROUTING_ACTION_SYSTEM_2,
  type RuntimeStateSnapshot,
} from '@/server/lilka/cognitive-runtime/domain/types/decision.types';
import { FakeDecisionModelAdapter } from '@/server/lilka/cognitive-runtime/outbound/adapters/fake-decision-model.adapter';

const state: RuntimeStateSnapshot = {
  stateVersion: 's1',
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

describe('FakeDecisionModelAdapter', () => {
  test('returns configured routing action without network', async () => {
    const adapter = new FakeDecisionModelAdapter();
    const result = await adapter.decide({
      domain: DECISION_DOMAIN_TOOL_ROUTING,
      state,
      space,
      backendConfig: { routingAction: ROUTING_ACTION_INVOKE_TOOL, toolName: 'grep', confidence: 0.99 },
    });

    expect(result.routingAction).toBe(ROUTING_ACTION_INVOKE_TOOL);
    expect(result.selectedToolName).toBe('grep');
    expect(result.confidence).toBe(0.99);
    expect(result.backend).toBe('fake');
  });

  test('defaults to SYSTEM_2 when no config', async () => {
    const adapter = new FakeDecisionModelAdapter();
    const result = await adapter.decide({ domain: DECISION_DOMAIN_TOOL_ROUTING, state, space });
    expect(result.routingAction).toBe(ROUTING_ACTION_SYSTEM_2);
  });
});
