import { describe, expect, test } from 'bun:test';
import { DecisionMaterializationService } from '@/server/lilka/cognitive-runtime/domain/services/decision-materialization.service';
import {
  DECISION_DOMAIN_MEMORY_ROUTING,
  DECISION_DOMAIN_SUBAGENT_ROUTING,
  DECISION_DOMAIN_TOOL_ARGS_CLOSED,
  DECISION_DOMAIN_TOOL_ROUTING,
  DECISION_DOMAIN_WORKFLOW_TRANSITION,
  MEMORY_ACTION_SEARCH,
  MEMORY_ACTION_STORE,
  ROUTING_ACTION_INVOKE_TOOL,
  ROUTING_ACTION_SYSTEM_2,
  SUBAGENT_STRATEGY_PARALLEL,
  SUBAGENT_STRATEGY_SEQUENTIAL,
  WORKFLOW_TRANSITION_ASK_HUMAN,
} from '@/server/lilka/cognitive-runtime/domain/types/decision.types';
import { DecisionBackendKind } from '@/server/shared/enums/cognitive-runtime/decision-backend-kind.enum';

const baseResult = {
  selections: [],
  backend: DecisionBackendKind.FAKE,
  durationMs: 1,
};

describe('DecisionMaterializationService', () => {
  const service = new DecisionMaterializationService();

  test('applyToolRouting materializes invoke tool plan', () => {
    const plan = service.applyToolRouting({
      ...baseResult,
      domain: DECISION_DOMAIN_TOOL_ROUTING,
      routingAction: ROUTING_ACTION_INVOKE_TOOL,
      selectedToolName: 'grep',
    });
    expect(plan).toEqual({ toolName: 'grep', skipLlmToolSelection: true, closedArgs: undefined });
  });

  test('applyClosedArgs returns closed argument map', () => {
    const args = service.applyClosedArgs({
      ...baseResult,
      domain: DECISION_DOMAIN_TOOL_ARGS_CLOSED,
      closedArgs: { directory: 'src' },
    });
    expect(args).toEqual({ directory: 'src' });
  });

  test('applyToolRouting returns null for a domain other than tool_routing', () => {
    const plan = service.applyToolRouting({
      ...baseResult,
      domain: DECISION_DOMAIN_TOOL_ARGS_CLOSED,
      routingAction: ROUTING_ACTION_INVOKE_TOOL,
      selectedToolName: 'grep',
    });
    expect(plan).toBeNull();
  });

  test('applyToolRouting returns null when SYSTEM_2 was selected (escalation, no invoke)', () => {
    const plan = service.applyToolRouting({
      ...baseResult,
      domain: DECISION_DOMAIN_TOOL_ROUTING,
      routingAction: ROUTING_ACTION_SYSTEM_2,
    });
    expect(plan).toBeNull();
  });

  test('applyToolRouting returns null when INVOKE_TOOL is selected without a resolved tool name', () => {
    const plan = service.applyToolRouting({
      ...baseResult,
      domain: DECISION_DOMAIN_TOOL_ROUTING,
      routingAction: ROUTING_ACTION_INVOKE_TOOL,
    });
    expect(plan).toBeNull();
  });

  test('applyToolRouting carries closed args through without touching open args', () => {
    const plan = service.applyToolRouting({
      ...baseResult,
      domain: DECISION_DOMAIN_TOOL_ROUTING,
      routingAction: ROUTING_ACTION_INVOKE_TOOL,
      selectedToolName: 'grep',
      closedArgs: { caseSensitive: 'false' },
    });
    expect(plan).toEqual({ toolName: 'grep', skipLlmToolSelection: true, closedArgs: { caseSensitive: 'false' } });
  });

  test('applyClosedArgs returns empty map for a domain other than tool_args_closed', () => {
    const args = service.applyClosedArgs({
      ...baseResult,
      domain: DECISION_DOMAIN_TOOL_ROUTING,
      closedArgs: { directory: 'src' },
    });
    expect(args).toEqual({});
  });

  test('applyClosedArgs returns empty map when no closed args were produced', () => {
    const args = service.applyClosedArgs({
      ...baseResult,
      domain: DECISION_DOMAIN_TOOL_ARGS_CLOSED,
    });
    expect(args).toEqual({});
  });

  test('applySubagentRouting builds plan from selections', () => {
    const plan = service.applySubagentRouting({
      ...baseResult,
      domain: DECISION_DOMAIN_SUBAGENT_ROUTING,
      selections: [
        { questionId: 'subagent_strategy', candidateId: SUBAGENT_STRATEGY_PARALLEL, label: 'parallel' },
        { questionId: 'subagent_choice', candidateId: 'agent:sub-1', label: 'Reviewer' },
      ],
    });
    expect(plan?.agentIds).toEqual(['sub-1']);
    expect(plan?.strategy).toBe(SUBAGENT_STRATEGY_PARALLEL);
  });

  test('applySubagentRouting returns null for a domain other than subagent_routing', () => {
    const plan = service.applySubagentRouting({
      ...baseResult,
      domain: DECISION_DOMAIN_MEMORY_ROUTING,
      selections: [{ questionId: 'subagent_choice', candidateId: 'agent:sub-1', label: 'Reviewer' }],
    });
    expect(plan).toBeNull();
  });

  test('applySubagentRouting returns null when SYSTEM_2 was selected (escalation, no delegation)', () => {
    const plan = service.applySubagentRouting({
      ...baseResult,
      domain: DECISION_DOMAIN_SUBAGENT_ROUTING,
      selections: [
        { questionId: 'subagent_strategy', candidateId: SUBAGENT_STRATEGY_PARALLEL, label: 'parallel' },
        { questionId: 'subagent_choice', candidateId: ROUTING_ACTION_SYSTEM_2, label: 's2' },
      ],
    });
    expect(plan).toBeNull();
  });

  test('applySubagentRouting honors sequential strategy selection', () => {
    const plan = service.applySubagentRouting({
      ...baseResult,
      domain: DECISION_DOMAIN_SUBAGENT_ROUTING,
      selections: [
        { questionId: 'subagent_strategy', candidateId: SUBAGENT_STRATEGY_SEQUENTIAL, label: 'sequential' },
        { questionId: 'subagent_choice', candidateId: 'agent:sub-1', label: 'Reviewer' },
      ],
    });
    expect(plan?.strategy).toBe(SUBAGENT_STRATEGY_SEQUENTIAL);
  });

  test('applySubagentRouting respects the maxParallel depth-limit flag', () => {
    const result = {
      ...baseResult,
      domain: DECISION_DOMAIN_SUBAGENT_ROUTING,
      selections: [
        { questionId: 'subagent_strategy', candidateId: SUBAGENT_STRATEGY_PARALLEL, label: 'parallel' },
        { questionId: 'subagent_choice', candidateId: 'agent:sub-1', label: 'Reviewer' },
      ],
    };
    expect(service.applySubagentRouting(result, 0)?.count).toBe(0);
    expect(service.applySubagentRouting(result, 5)?.count).toBe(1);
  });

  test('applySubagentRouting passes through an already-typed subagentPlan untouched', () => {
    const typedPlan = { agentIds: ['sub-1', 'sub-2'], strategy: SUBAGENT_STRATEGY_PARALLEL, count: 2 };
    const plan = service.applySubagentRouting({
      ...baseResult,
      domain: DECISION_DOMAIN_SUBAGENT_ROUTING,
      subagentPlan: typedPlan,
    } as never);
    expect(plan).toBe(typedPlan as never);
  });

  test('applyMemoryRouting maps action and scope', () => {
    const plan = service.applyMemoryRouting({
      ...baseResult,
      domain: DECISION_DOMAIN_MEMORY_ROUTING,
      selections: [
        { questionId: 'memory_action', candidateId: MEMORY_ACTION_SEARCH, label: 'search' },
        { questionId: 'memory_scope', candidateId: 'scope:PROJECT', label: 'PROJECT' },
      ],
    });
    expect(plan).toEqual({ action: MEMORY_ACTION_SEARCH, scope: 'PROJECT' });
  });

  test('applyMemoryRouting returns null for a domain other than memory_routing', () => {
    const plan = service.applyMemoryRouting({
      ...baseResult,
      domain: DECISION_DOMAIN_SUBAGENT_ROUTING,
      selections: [
        { questionId: 'memory_action', candidateId: MEMORY_ACTION_SEARCH, label: 'search' },
        { questionId: 'memory_scope', candidateId: 'scope:PROJECT', label: 'PROJECT' },
      ],
    });
    expect(plan).toBeNull();
  });

  test('applyMemoryRouting returns null when SYSTEM_2 was selected (escalation, no routing)', () => {
    const plan = service.applyMemoryRouting({
      ...baseResult,
      domain: DECISION_DOMAIN_MEMORY_ROUTING,
      selections: [{ questionId: 'memory_action', candidateId: ROUTING_ACTION_SYSTEM_2, label: 's2' }],
    });
    expect(plan).toBeNull();
  });

  test('applyMemoryRouting returns null without an accompanying scope (no silent escalation)', () => {
    const plan = service.applyMemoryRouting({
      ...baseResult,
      domain: DECISION_DOMAIN_MEMORY_ROUTING,
      selections: [{ questionId: 'memory_action', candidateId: MEMORY_ACTION_STORE, label: 'store' }],
    });
    expect(plan).toBeNull();
  });

  test('applyMemoryRouting passes through an already-typed memoryAction untouched', () => {
    const plan = service.applyMemoryRouting({
      ...baseResult,
      domain: DECISION_DOMAIN_MEMORY_ROUTING,
      memoryAction: { action: MEMORY_ACTION_STORE, scope: 'AGENT' },
    });
    expect(plan).toEqual({ action: MEMORY_ACTION_STORE, scope: 'AGENT' });
  });

  test('applyWorkflowTransition maps target step', () => {
    const plan = service.applyWorkflowTransition({
      ...baseResult,
      domain: DECISION_DOMAIN_WORKFLOW_TRANSITION,
      selections: [{ questionId: 'workflow_transition', candidateId: 'step:step-b', label: 'Go to B' }],
    });
    expect(plan?.targetStepId).toBe('step-b');
  });

  test('applyWorkflowTransition maps escalation kinds without a target step', () => {
    const plan = service.applyWorkflowTransition({
      ...baseResult,
      domain: DECISION_DOMAIN_WORKFLOW_TRANSITION,
      selections: [{ questionId: 'workflow_transition', candidateId: WORKFLOW_TRANSITION_ASK_HUMAN, label: 'Ask human' }],
    });
    expect(plan).toEqual({ kind: WORKFLOW_TRANSITION_ASK_HUMAN });
  });

  test('applyWorkflowTransition returns null for a domain other than workflow_transition', () => {
    const plan = service.applyWorkflowTransition({
      ...baseResult,
      domain: DECISION_DOMAIN_SUBAGENT_ROUTING,
      selections: [{ questionId: 'workflow_transition', candidateId: 'step:step-b', label: 'Go to B' }],
    });
    expect(plan).toBeNull();
  });

  test('applyWorkflowTransition returns null when no transition selection is present', () => {
    const plan = service.applyWorkflowTransition({
      ...baseResult,
      domain: DECISION_DOMAIN_WORKFLOW_TRANSITION,
      selections: [],
    });
    expect(plan).toBeNull();
  });

  test('applyWorkflowTransition passes through an already-typed workflowTransition untouched', () => {
    const plan = service.applyWorkflowTransition({
      ...baseResult,
      domain: DECISION_DOMAIN_WORKFLOW_TRANSITION,
      workflowTransition: { kind: WORKFLOW_TRANSITION_ASK_HUMAN, targetStepId: 'step-z' },
    });
    expect(plan).toEqual({ kind: WORKFLOW_TRANSITION_ASK_HUMAN, targetStepId: 'step-z' });
  });
});
