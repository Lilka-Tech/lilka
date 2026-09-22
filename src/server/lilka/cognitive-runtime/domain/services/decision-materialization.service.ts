import type { UUID } from '@/server/shared/types/uuid';
import {
  DECISION_DOMAIN_MEMORY_ROUTING,
  DECISION_DOMAIN_SUBAGENT_ROUTING,
  DECISION_DOMAIN_TOOL_ARGS_CLOSED,
  DECISION_DOMAIN_TOOL_ROUTING,
  DECISION_DOMAIN_WORKFLOW_TRANSITION,
  type DecisionResult,
  type DecisionSpace,
  type MaterializedToolRouting,
  MEMORY_ACTION_IGNORE,
  type MemoryRoutingPlan,
  ROUTING_ACTION_INVOKE_TOOL,
  ROUTING_ACTION_SYSTEM_2,
  SUBAGENT_STRATEGY_PARALLEL,
  SUBAGENT_STRATEGY_SEQUENTIAL,
  type SubagentRoutingPlan,
  WORKFLOW_TRANSITION_CONTINUE,
  type WorkflowTransitionPlan,
} from '../types/decision.types';

export class DecisionMaterializationService {
  inspect(space: DecisionSpace) {
    return space.questions.flatMap((question) =>
      question.kind === 'choice'
        ? question.options.map((option) => ({
            questionId: question.id,
            candidateId: option.id,
            kind: option.kind,
            target: option.metadata ?? {},
          }))
        : [],
    );
  }
  applyToolRouting(result: DecisionResult): MaterializedToolRouting | null {
    if (result.domain !== DECISION_DOMAIN_TOOL_ROUTING) return null;
    if (result.routingAction !== ROUTING_ACTION_INVOKE_TOOL || !result.selectedToolName) return null;
    return {
      toolName: result.selectedToolName,
      skipLlmToolSelection: true,
      closedArgs: result.closedArgs,
    };
  }

  applyClosedArgs(result: DecisionResult): Record<string, unknown> {
    if (result.domain !== DECISION_DOMAIN_TOOL_ARGS_CLOSED) return {};
    return result.closedArgs ?? {};
  }

  applySubagentRouting(result: DecisionResult, maxParallel = 3): SubagentRoutingPlan | null {
    if (result.domain !== DECISION_DOMAIN_SUBAGENT_ROUTING) return null;
    if (result.subagentPlan) return result.subagentPlan;

    const strategySelection = result.selections.find((item) => item.questionId === 'subagent_strategy')?.candidateId;
    const agentSelection = result.selections.find((item) => item.questionId === 'subagent_choice')?.candidateId;
    if (!agentSelection || agentSelection === ROUTING_ACTION_SYSTEM_2) return null;

    const agentId = agentSelection.replace(/^agent:/, '') as UUID;
    const strategy = strategySelection === SUBAGENT_STRATEGY_SEQUENTIAL ? SUBAGENT_STRATEGY_SEQUENTIAL : SUBAGENT_STRATEGY_PARALLEL;

    return {
      agentIds: [agentId],
      strategy,
      count: Math.min(1, maxParallel),
    };
  }

  applyMemoryRouting(result: DecisionResult): MemoryRoutingPlan | null {
    if (result.domain !== DECISION_DOMAIN_MEMORY_ROUTING) return null;
    if (result.memoryAction) {
      return { action: result.memoryAction.action, scope: result.memoryAction.scope };
    }

    const action = result.selections.find((item) => item.questionId === 'memory_action')?.candidateId;
    const scopeId = result.selections.find((item) => item.questionId === 'memory_scope')?.candidateId;
    if (!action || action === ROUTING_ACTION_SYSTEM_2 || action === MEMORY_ACTION_IGNORE) return null;

    const scope = scopeId?.replace(/^scope:/, '') as MemoryRoutingPlan['scope'];
    if (!scope) return null;

    return {
      action: action as MemoryRoutingPlan['action'],
      scope,
    };
  }

  applyWorkflowTransition(result: DecisionResult): WorkflowTransitionPlan | null {
    if (result.domain !== DECISION_DOMAIN_WORKFLOW_TRANSITION) return null;
    if (result.workflowTransition) return result.workflowTransition;

    const selection = result.selections.find((item) => item.questionId === 'workflow_transition');
    if (!selection) return null;

    if (selection.candidateId.startsWith('step:')) {
      return {
        kind: WORKFLOW_TRANSITION_CONTINUE,
        targetStepId: selection.candidateId.replace(/^step:/, ''),
      };
    }

    return { kind: selection.candidateId as WorkflowTransitionPlan['kind'] };
  }
}
