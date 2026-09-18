import { describe, expect, test } from 'bun:test';
import { DecisionValidationService } from '@/server/lilka/cognitive-runtime/domain/services/decision-validation.service';
import {
  DECISION_DOMAIN_KNOWLEDGE_GATE,
  DECISION_DOMAIN_MEMORY_ROUTING,
  DECISION_DOMAIN_SUBAGENT_ROUTING,
  DECISION_DOMAIN_TOOL_ARGS_CLOSED,
  DECISION_DOMAIN_TOOL_ROUTING,
  DECISION_DOMAIN_WORKFLOW_TRANSITION,
  type DecisionResult,
  type DecisionSpace,
  MEMORY_ACTION_SEARCH,
  ROUTING_ACTION_INVOKE_TOOL,
  ROUTING_ACTION_SYSTEM_2,
  type RuntimeStateSnapshot,
  SUBAGENT_STRATEGY_PARALLEL,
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

const baseLiveState: RuntimeStateSnapshot = {
  stateVersion: 'live1',
  availableTools: [{ name: 'read_file', description: 'read' }],
  permissions: { toolUseMode: 'direct', toolPermissionCount: 1 },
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

  test('revalidateBeforeMaterialize rejects phantom candidate id not in space', () => {
    const result: DecisionResult = {
      domain: DECISION_DOMAIN_TOOL_ROUTING,
      selections: [
        { questionId: 'routing_action', candidateId: ROUTING_ACTION_INVOKE_TOOL, label: ROUTING_ACTION_INVOKE_TOOL },
        { questionId: 'tool_choice', candidateId: 'tool:phantom', label: 'phantom' },
      ],
      backend: 'fake',
      durationMs: 1,
    };

    const outcome = validation.revalidateBeforeMaterialize(DECISION_DOMAIN_TOOL_ROUTING, result, baseLiveState, space);
    expect(outcome.valid).toBe(false);
    expect(outcome.stale).toBe(true);
    expect(outcome.reason).toBe('candidate_not_in_space');
  });

  test('revalidateBeforeMaterialize short-circuits when result already marked stale (version mismatch upstream)', () => {
    const result: DecisionResult = {
      domain: DECISION_DOMAIN_TOOL_ROUTING,
      selections: [{ questionId: 'routing_action', candidateId: ROUTING_ACTION_INVOKE_TOOL, label: ROUTING_ACTION_INVOKE_TOOL }],
      backend: 'fake',
      durationMs: 1,
      stale: true,
    };

    const outcome = validation.revalidateBeforeMaterialize(DECISION_DOMAIN_TOOL_ROUTING, result, baseLiveState, space);
    expect(outcome.valid).toBe(false);
    expect(outcome.stale).toBe(true);
    expect(outcome.reason).toBe('result_marked_stale');
  });

  test('revalidateBeforeMaterialize detects tool no longer available in live state', () => {
    const result: DecisionResult = {
      domain: DECISION_DOMAIN_TOOL_ROUTING,
      selections: [
        { questionId: 'routing_action', candidateId: ROUTING_ACTION_INVOKE_TOOL, label: ROUTING_ACTION_INVOKE_TOOL },
        { questionId: 'tool_choice', candidateId: 'tool:read_file', label: 'read_file' },
      ],
      routingAction: ROUTING_ACTION_INVOKE_TOOL,
      selectedToolName: 'read_file',
      backend: 'fake',
      durationMs: 1,
    };
    const driftedLiveState: RuntimeStateSnapshot = { ...baseLiveState, availableTools: [] };

    const outcome = validation.revalidateBeforeMaterialize(DECISION_DOMAIN_TOOL_ROUTING, result, driftedLiveState, space);
    expect(outcome.valid).toBe(false);
    expect(outcome.stale).toBe(true);
    expect(outcome.reason).toBe('tool_no_longer_available');
  });

  test('revalidateBeforeMaterialize accepts tool still available in live state', () => {
    const result: DecisionResult = {
      domain: DECISION_DOMAIN_TOOL_ROUTING,
      selections: [
        { questionId: 'routing_action', candidateId: ROUTING_ACTION_INVOKE_TOOL, label: ROUTING_ACTION_INVOKE_TOOL },
        { questionId: 'tool_choice', candidateId: 'tool:read_file', label: 'read_file' },
      ],
      routingAction: ROUTING_ACTION_INVOKE_TOOL,
      selectedToolName: 'read_file',
      backend: 'fake',
      durationMs: 1,
    };

    const outcome = validation.revalidateBeforeMaterialize(DECISION_DOMAIN_TOOL_ROUTING, result, baseLiveState, space);
    expect(outcome.valid).toBe(true);
    expect(outcome.stale).toBe(false);
  });

  test('revalidateBeforeMaterialize detects closed argument value dropped from live enum', () => {
    const argSpace: DecisionSpace = {
      domain: DECISION_DOMAIN_TOOL_ARGS_CLOSED,
      candidateSetVersion: 'args-1',
      questions: [
        {
          id: 'arg:mode',
          instruction: 'pick mode',
          kind: 'choice',
          options: [
            { id: 'value:fast', label: 'fast', kind: 'arg_value' },
            { id: ROUTING_ACTION_SYSTEM_2, label: 's2', kind: 'escalation' },
          ],
        },
      ],
    };
    const result: DecisionResult = {
      domain: DECISION_DOMAIN_TOOL_ARGS_CLOSED,
      selections: [{ questionId: 'arg:mode', candidateId: 'value:fast', label: 'fast' }],
      closedArgs: { mode: 'fast' },
      backend: 'fake',
      durationMs: 1,
    };
    const driftedLiveState: RuntimeStateSnapshot = {
      ...baseLiveState,
      toolArgumentSchemas: { grep: { properties: { mode: { enum: ['slow'] } } } },
    };

    const outcome = validation.revalidateBeforeMaterialize(DECISION_DOMAIN_TOOL_ARGS_CLOSED, result, driftedLiveState, argSpace, {
      selectedToolName: 'grep',
    });
    expect(outcome.valid).toBe(false);
    expect(outcome.stale).toBe(true);
    expect(outcome.reason).toBe('closed_arg_value_not_in_enum');
  });

  test('revalidateBeforeMaterialize detects subagent no longer authorized', () => {
    const subagentSpace: DecisionSpace = {
      domain: DECISION_DOMAIN_SUBAGENT_ROUTING,
      candidateSetVersion: 'sub-1',
      questions: [
        {
          id: 'subagent_strategy',
          instruction: 'strategy',
          kind: 'choice',
          options: [{ id: SUBAGENT_STRATEGY_PARALLEL, label: 'parallel', kind: 'strategy' }],
        },
        {
          id: 'subagent_choice',
          instruction: 'pick agent',
          kind: 'choice',
          options: [{ id: 'agent:sub-1', label: 'Reviewer', kind: 'subagent' }],
        },
      ],
    };
    const result: DecisionResult = {
      domain: DECISION_DOMAIN_SUBAGENT_ROUTING,
      selections: [
        { questionId: 'subagent_strategy', candidateId: SUBAGENT_STRATEGY_PARALLEL, label: 'parallel' },
        { questionId: 'subagent_choice', candidateId: 'agent:sub-1', label: 'Reviewer' },
      ],
      backend: 'fake',
      durationMs: 1,
    };
    const driftedLiveState: RuntimeStateSnapshot = { ...baseLiveState, availableAgents: [] };

    const outcome = validation.revalidateBeforeMaterialize(DECISION_DOMAIN_SUBAGENT_ROUTING, result, driftedLiveState, subagentSpace);
    expect(outcome.valid).toBe(false);
    expect(outcome.stale).toBe(true);
    expect(outcome.reason).toBe('subagent_no_longer_available');
  });

  test('revalidateBeforeMaterialize detects memory scope no longer authorized', () => {
    const memorySpace: DecisionSpace = {
      domain: DECISION_DOMAIN_MEMORY_ROUTING,
      candidateSetVersion: 'mem-1',
      questions: [
        {
          id: 'memory_action',
          instruction: 'action',
          kind: 'choice',
          options: [{ id: MEMORY_ACTION_SEARCH, label: 'search', kind: 'memory_action' }],
        },
        {
          id: 'memory_scope',
          instruction: 'scope',
          kind: 'choice',
          options: [{ id: 'scope:PROJECT', label: 'PROJECT', kind: 'memory_scope' }],
        },
      ],
    };
    const result: DecisionResult = {
      domain: DECISION_DOMAIN_MEMORY_ROUTING,
      selections: [
        { questionId: 'memory_action', candidateId: MEMORY_ACTION_SEARCH, label: 'search' },
        { questionId: 'memory_scope', candidateId: 'scope:PROJECT', label: 'PROJECT' },
      ],
      backend: 'fake',
      durationMs: 1,
    };
    const driftedLiveState: RuntimeStateSnapshot = { ...baseLiveState, memoryCandidates: [{ scope: 'PROJECT', authorized: false }] };

    const outcome = validation.revalidateBeforeMaterialize(DECISION_DOMAIN_MEMORY_ROUTING, result, driftedLiveState, memorySpace);
    expect(outcome.valid).toBe(false);
    expect(outcome.stale).toBe(true);
    expect(outcome.reason).toBe('memory_scope_no_longer_authorized');
  });

  test('revalidateBeforeMaterialize detects knowledge chunk no longer available', () => {
    const knowledgeSpace: DecisionSpace = {
      domain: DECISION_DOMAIN_KNOWLEDGE_GATE,
      candidateSetVersion: 'kg-1',
      questions: [
        {
          id: 'knowledge_gate',
          instruction: 'gate',
          kind: 'choice',
          options: [{ id: 'chunk:c1', label: 'chunk 1', kind: 'knowledge_chunk' }],
        },
      ],
    };
    const result: DecisionResult = {
      domain: DECISION_DOMAIN_KNOWLEDGE_GATE,
      selections: [{ questionId: 'knowledge_gate', candidateId: 'chunk:c1', label: 'chunk 1' }],
      selectedChunkIds: ['c1'],
      backend: 'fake',
      durationMs: 1,
    };
    const driftedLiveState: RuntimeStateSnapshot = { ...baseLiveState, knowledgeCandidates: [] };

    const outcome = validation.revalidateBeforeMaterialize(DECISION_DOMAIN_KNOWLEDGE_GATE, result, driftedLiveState, knowledgeSpace);
    expect(outcome.valid).toBe(false);
    expect(outcome.stale).toBe(true);
    expect(outcome.reason).toBe('knowledge_chunk_no_longer_available');
  });

  test('revalidateBeforeMaterialize detects workflow target no longer allowed', () => {
    const workflowSpace: DecisionSpace = {
      domain: DECISION_DOMAIN_WORKFLOW_TRANSITION,
      candidateSetVersion: 'wf-1',
      questions: [
        {
          id: 'workflow_transition',
          instruction: 'transition',
          kind: 'choice',
          options: [{ id: 'step:step-b', label: 'Go to B', kind: 'workflow_transition' }],
        },
      ],
    };
    const result: DecisionResult = {
      domain: DECISION_DOMAIN_WORKFLOW_TRANSITION,
      selections: [{ questionId: 'workflow_transition', candidateId: 'step:step-b', label: 'Go to B' }],
      backend: 'fake',
      durationMs: 1,
    };
    const driftedLiveState: RuntimeStateSnapshot = { ...baseLiveState, workflowTransitions: [] };

    const outcome = validation.revalidateBeforeMaterialize(DECISION_DOMAIN_WORKFLOW_TRANSITION, result, driftedLiveState, workflowSpace);
    expect(outcome.valid).toBe(false);
    expect(outcome.stale).toBe(true);
    expect(outcome.reason).toBe('workflow_target_no_longer_allowed');
  });
});
