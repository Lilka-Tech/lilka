import { describe, expect, test } from 'bun:test';
import { DecisionValidationService } from '@/server/lilka/cognitive-runtime/domain/services/decision-validation.service';
import {
  DECISION_DOMAIN_TOOL_ROUTING,
  type DecisionResult,
  type DecisionSpace,
  ROUTING_ACTION_INVOKE_TOOL,
  ROUTING_ACTION_SYSTEM_2,
} from '@/server/lilka/cognitive-runtime/domain/types/decision.types';

const space: DecisionSpace = {
  domain: DECISION_DOMAIN_TOOL_ROUTING,
  candidateSetVersion: 'abc123',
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
      instruction: 'pick tool',
      kind: 'choice',
      options: [{ id: 'tool:read_file', label: 'read_file', kind: 'tool', metadata: { toolName: 'read_file' } }],
    },
  ],
};

describe('DecisionValidationService', () => {
  const validation = new DecisionValidationService();

  test('accepts valid tool routing decision', () => {
    const result: DecisionResult = {
      domain: DECISION_DOMAIN_TOOL_ROUTING,
      selections: [
        { questionId: 'routing_action', candidateId: ROUTING_ACTION_INVOKE_TOOL, label: ROUTING_ACTION_INVOKE_TOOL },
        { questionId: 'tool_choice', candidateId: 'tool:read_file', label: 'read_file' },
      ],
      backend: 'fake',
      durationMs: 1,
    };

    const outcome = validation.validate(space, result, 'abc123');
    expect(outcome.valid).toBe(true);
    expect(outcome.selectedToolName).toBe('read_file');
  });

  test('marks stale when candidate set version differs', () => {
    const result: DecisionResult = {
      domain: DECISION_DOMAIN_TOOL_ROUTING,
      selections: [{ questionId: 'routing_action', candidateId: ROUTING_ACTION_SYSTEM_2, label: ROUTING_ACTION_SYSTEM_2 }],
      backend: 'fake',
      durationMs: 1,
    };

    const outcome = validation.validate(space, result, 'other-version');
    expect(outcome.valid).toBe(false);
    expect(outcome.stale).toBe(true);
  });

  test('rejects unknown tool candidate', () => {
    const result: DecisionResult = {
      domain: DECISION_DOMAIN_TOOL_ROUTING,
      selections: [
        { questionId: 'routing_action', candidateId: ROUTING_ACTION_INVOKE_TOOL, label: ROUTING_ACTION_INVOKE_TOOL },
        { questionId: 'tool_choice', candidateId: 'tool:missing', label: 'missing' },
      ],
      backend: 'fake',
      durationMs: 1,
    };

    const outcome = validation.validate(space, result, 'abc123');
    expect(outcome.valid).toBe(false);
    expect(outcome.stale).toBe(true);
  });
});
