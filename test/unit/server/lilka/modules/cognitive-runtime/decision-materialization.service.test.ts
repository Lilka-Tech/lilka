import { describe, expect, test } from 'bun:test';
import { DecisionMaterializationService } from '@/server/lilka/cognitive-runtime/domain/services/decision-materialization.service';
import {
  DECISION_DOMAIN_MEMORY_ROUTING,
  DECISION_DOMAIN_SUBAGENT_ROUTING,
  DECISION_DOMAIN_TOOL_ARGS_CLOSED,
  DECISION_DOMAIN_TOOL_ROUTING,
  DECISION_DOMAIN_WORKFLOW_TRANSITION,
  MEMORY_ACTION_SEARCH,
  ROUTING_ACTION_INVOKE_TOOL,
  SUBAGENT_STRATEGY_PARALLEL,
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

  test('applyWorkflowTransition maps target step', () => {
    const plan = service.applyWorkflowTransition({
      ...baseResult,
      domain: DECISION_DOMAIN_WORKFLOW_TRANSITION,
      selections: [{ questionId: 'workflow_transition', candidateId: 'step:step-b', label: 'Go to B' }],
    });
    expect(plan?.targetStepId).toBe('step-b');
  });
});
