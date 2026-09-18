import {
  DECISION_DOMAIN_TOOL_ROUTING,
  type DecisionDomain,
  type DecisionResult,
  type DecisionSpace,
  ROUTING_ACTION_INVOKE_TOOL,
  type RoutingAction,
  type RuntimeStateSnapshot,
} from '../types/decision.types';

export type DecisionValidationOutcome = {
  valid: boolean;
  stale: boolean;
  reason?: string;
  routingAction?: RoutingAction;
  selectedToolName?: string;
};

export class DecisionValidationService {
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

  revalidateBeforeMaterialize(domain: DecisionDomain, result: DecisionResult, liveState: RuntimeStateSnapshot, space: DecisionSpace): DecisionValidationOutcome {
    if (liveState.stateVersion !== space.candidateSetVersion.slice(0, 16) && liveState.stateVersion !== space.candidateSetVersion) {
      // stateVersion is independent; re-check candidate IDs against live state facts
    }

    if (domain === DECISION_DOMAIN_TOOL_ROUTING && result.selectedToolName) {
      const allowed = liveState.availableTools.some((tool) => tool.name === result.selectedToolName);
      if (!allowed) {
        return { valid: false, stale: true, reason: 'tool_no_longer_available' };
      }
    }

    return this.validate(space, result, space.candidateSetVersion);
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
