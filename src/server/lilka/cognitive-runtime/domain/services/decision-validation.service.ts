import {
  DECISION_DOMAIN_KNOWLEDGE_GATE,
  DECISION_DOMAIN_MEMORY_ROUTING,
  DECISION_DOMAIN_SUBAGENT_ROUTING,
  DECISION_DOMAIN_TOOL_ARGS_CLOSED,
  DECISION_DOMAIN_TOOL_ROUTING,
  DECISION_DOMAIN_WORKFLOW_TRANSITION,
  type DecisionDomain,
  type DecisionResult,
  type DecisionSpace,
  ROUTING_ACTION_INVOKE_TOOL,
  type RoutingAction,
  type RuntimeStateSnapshot,
} from '../types/decision.types';
import { ArgumentClassificationService } from './argument-classification.service';

export type DecisionValidationOutcome = {
  valid: boolean;
  stale: boolean;
  reason?: string;
  routingAction?: RoutingAction;
  selectedToolName?: string;
};

export type RevalidateContext = {
  /** Tool chosen by the parent tool_routing decision; required to drift-check tool_args_closed. */
  selectedToolName?: string;
};

export class DecisionValidationService {
  private readonly argumentClassification = new ArgumentClassificationService();

  validate(space: DecisionSpace, result: DecisionResult, currentCandidateSetVersion: string): DecisionValidationOutcome {
    if (result.stale) {
      return { valid: false, stale: true, reason: 'result_marked_stale' };
    }
    if (space.candidateSetVersion !== currentCandidateSetVersion) {
      return { valid: false, stale: true, reason: 'candidate_set_version_mismatch' };
    }

    for (const selection of result.selections) {
      const question = space.questions.find((item) => item.id === selection.questionId);
      if (!question) {
        return { valid: false, stale: true, reason: 'unknown_question' };
      }
      if (!question.options.some((option) => option.id === selection.candidateId)) {
        return { valid: false, stale: true, reason: 'candidate_not_in_space' };
      }
    }

    if (space.domain === DECISION_DOMAIN_TOOL_ROUTING) {
      return this.validateToolRouting(space, result);
    }

    return { valid: result.selections.length > 0, stale: false };
  }

  /**
   * Re-checks a decision against the *live* runtime facts (permissions, tool registry,
   * subagent roster, memory scopes, knowledge candidates, workflow transitions) right before
   * materialization. Covers every decision domain, not just tool_routing: candidates that were
   * legal when the space was built may have drifted (permission revoked, tool removed, agent
   * unassigned, step no longer allowed) between decide() and materialize().
   */
  revalidateBeforeMaterialize(
    domain: DecisionDomain,
    result: DecisionResult,
    liveState: RuntimeStateSnapshot,
    space: DecisionSpace,
    context?: RevalidateContext,
  ): DecisionValidationOutcome {
    const structural = this.validate(space, result, space.candidateSetVersion);
    if (!structural.valid) {
      return structural;
    }

    const drift = this.detectLiveStateDrift(domain, result, liveState, context);
    if (drift) {
      return drift;
    }

    return structural;
  }

  private detectLiveStateDrift(
    domain: DecisionDomain,
    result: DecisionResult,
    liveState: RuntimeStateSnapshot,
    context?: RevalidateContext,
  ): DecisionValidationOutcome | null {
    switch (domain) {
      case DECISION_DOMAIN_TOOL_ROUTING:
        return this.driftToolRouting(result, liveState);
      case DECISION_DOMAIN_TOOL_ARGS_CLOSED:
        return this.driftClosedArgs(result, liveState, context);
      case DECISION_DOMAIN_SUBAGENT_ROUTING:
        return this.driftSubagentRouting(result, liveState);
      case DECISION_DOMAIN_MEMORY_ROUTING:
        return this.driftMemoryRouting(result, liveState);
      case DECISION_DOMAIN_KNOWLEDGE_GATE:
        return this.driftKnowledgeGate(result, liveState);
      case DECISION_DOMAIN_WORKFLOW_TRANSITION:
        return this.driftWorkflowTransition(result, liveState);
      default:
        return null;
    }
  }

  private driftToolRouting(result: DecisionResult, liveState: RuntimeStateSnapshot): DecisionValidationOutcome | null {
    if (result.routingAction !== ROUTING_ACTION_INVOKE_TOOL || !result.selectedToolName) {
      return null;
    }
    const allowed = liveState.availableTools.some((tool) => tool.name === result.selectedToolName);
    if (!allowed) {
      return { valid: false, stale: true, reason: 'tool_no_longer_available' };
    }
    return null;
  }

  private driftClosedArgs(result: DecisionResult, liveState: RuntimeStateSnapshot, context?: RevalidateContext): DecisionValidationOutcome | null {
    const toolName = context?.selectedToolName;
    if (!toolName || !result.closedArgs || Object.keys(result.closedArgs).length === 0) {
      return null;
    }

    const schema = liveState.toolArgumentSchemas?.[toolName];
    if (!schema) {
      return { valid: false, stale: true, reason: 'tool_schema_no_longer_available' };
    }

    const classified = this.argumentClassification.classifyToolParameters(schema);
    for (const [paramName, value] of Object.entries(result.closedArgs)) {
      const param = classified.find((item) => item.name === paramName);
      if (!param || !param.closed) {
        return { valid: false, stale: true, reason: 'closed_arg_no_longer_closed' };
      }
      if (param.enumValues && !param.enumValues.includes(String(value))) {
        return { valid: false, stale: true, reason: 'closed_arg_value_not_in_enum' };
      }
    }

    return null;
  }

  private driftSubagentRouting(result: DecisionResult, liveState: RuntimeStateSnapshot): DecisionValidationOutcome | null {
    const selection = result.selections.find((item) => item.questionId === 'subagent_choice' && item.candidateId.startsWith('agent:'));
    const agentId = result.subagentPlan?.agentIds[0] ?? (selection ? selection.candidateId.replace(/^agent:/, '') : undefined);
    if (!agentId) {
      return null;
    }
    const allowed = (liveState.availableAgents ?? []).some((agent) => agent.agentId === agentId);
    if (!allowed) {
      return { valid: false, stale: true, reason: 'subagent_no_longer_available' };
    }
    return null;
  }

  private driftMemoryRouting(result: DecisionResult, liveState: RuntimeStateSnapshot): DecisionValidationOutcome | null {
    const selection = result.selections.find((item) => item.questionId === 'memory_scope' && item.candidateId.startsWith('scope:'));
    const scope = result.memoryAction?.scope ?? (selection ? selection.candidateId.replace(/^scope:/, '') : undefined);
    if (!scope) {
      return null;
    }
    const allowed = (liveState.memoryCandidates ?? []).some((item) => item.scope === scope && item.authorized);
    if (!allowed) {
      return { valid: false, stale: true, reason: 'memory_scope_no_longer_authorized' };
    }
    return null;
  }

  private driftKnowledgeGate(result: DecisionResult, liveState: RuntimeStateSnapshot): DecisionValidationOutcome | null {
    const selectedFromSelections = result.selections
      .filter((item) => item.questionId === 'knowledge_gate' && item.candidateId.startsWith('chunk:'))
      .map((item) => item.candidateId.replace(/^chunk:/, ''));
    const chunkIds = result.selectedChunkIds ?? selectedFromSelections;
    if (chunkIds.length === 0) {
      return null;
    }
    const available = new Set((liveState.knowledgeCandidates ?? []).map((item) => String(item.chunkId)));
    const hasMissing = chunkIds.some((id) => !available.has(id));
    if (hasMissing) {
      return { valid: false, stale: true, reason: 'knowledge_chunk_no_longer_available' };
    }
    return null;
  }

  private driftWorkflowTransition(result: DecisionResult, liveState: RuntimeStateSnapshot): DecisionValidationOutcome | null {
    const selection = result.selections.find((item) => item.questionId === 'workflow_transition' && item.candidateId.startsWith('step:'));
    const targetStepId = result.workflowTransition?.targetStepId ?? (selection ? selection.candidateId.replace(/^step:/, '') : undefined);
    if (!targetStepId) {
      return null;
    }
    const allowed = (liveState.workflowTransitions ?? []).some((item) => item.targetStepId === targetStepId);
    if (!allowed) {
      return { valid: false, stale: true, reason: 'workflow_target_no_longer_allowed' };
    }
    return null;
  }

  private validateToolRouting(space: DecisionSpace, result: DecisionResult): DecisionValidationOutcome {
    const routingSelection = result.selections.find((item) => item.questionId === 'routing_action');
    if (!routingSelection) {
      return { valid: false, stale: false, reason: 'missing_routing_action' };
    }

    const routingQuestion = space.questions.find((item) => item.id === 'routing_action');
    const routingCandidate = routingQuestion?.options.find((item) => item.id === routingSelection.candidateId);
    if (!routingCandidate) {
      return { valid: false, stale: true, reason: 'routing_candidate_not_in_space' };
    }

    const routingAction = routingCandidate.id as RoutingAction;

    if (routingAction === ROUTING_ACTION_INVOKE_TOOL) {
      const toolSelection = result.selections.find((item) => item.questionId === 'tool_choice');
      if (!toolSelection) {
        return { valid: false, stale: false, reason: 'missing_tool_choice', routingAction };
      }
      const toolQuestion = space.questions.find((item) => item.id === 'tool_choice');
      const toolCandidate = toolQuestion?.options.find((item) => item.id === toolSelection.candidateId);
      if (!toolCandidate) {
        return { valid: false, stale: true, reason: 'tool_candidate_not_in_space', routingAction };
      }
      return {
        valid: true,
        stale: false,
        routingAction,
        selectedToolName: (toolCandidate.metadata?.toolName as string | undefined) ?? result.selectedToolName,
      };
    }

    return { valid: true, stale: false, routingAction };
  }
}
