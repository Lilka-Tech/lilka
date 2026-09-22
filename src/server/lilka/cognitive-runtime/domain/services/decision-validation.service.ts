import {
  choiceOptions,
  DECISION_DOMAIN_KNOWLEDGE_GATE,
  DECISION_DOMAIN_MEMORY_ROUTING,
  DECISION_DOMAIN_SUBAGENT_ROUTING,
  DECISION_DOMAIN_TOOL_ARGS_CLOSED,
  DECISION_DOMAIN_TOOL_ROUTING,
  DECISION_DOMAIN_WORKFLOW_TRANSITION,
  type DecisionCandidate,
  type DecisionDomain,
  type DecisionResult,
  type DecisionSelection,
  type DecisionSpace,
  MEMORY_ACTION_IGNORE,
  ROUTING_ACTION_INVOKE_TOOL,
  ROUTING_ACTION_SYSTEM_2,
  ROUTING_ACTION_UNSUPPORTED,
  type RoutingAction,
  type RuntimeStateSnapshot,
  SUBAGENT_STRATEGY_PARALLEL,
  WORKFLOW_TRANSITION_CONTINUE,
} from '../types/decision.types';
import { ArgumentClassificationService } from './argument-classification.service';

export type DecisionValidationOutcome = {
  valid: boolean;
  stale: boolean;
  reason?: string;
  routingAction?: RoutingAction;
  selectedToolName?: string;
  result?: DecisionResult;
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
      return {
        valid: false,
        stale: true,
        reason: 'candidate_set_version_mismatch',
      };
    }

    if (result.domain !== space.domain || !Array.isArray(result.selections)) {
      return { valid: false, stale: false, reason: 'decision_domain_mismatch' };
    }
    const selected = new Map<string, DecisionSelection>();
    for (const selection of result.selections) {
      const question = space.questions.find((item) => item.id === selection.questionId);
      if (!question) return { valid: false, stale: true, reason: 'unknown_question' };
      if (selected.has(selection.questionId))
        return {
          valid: false,
          stale: false,
          reason: 'duplicate_question_selection',
        };
      selected.set(selection.questionId, selection);
    }

    const selections: DecisionSelection[] = [];
    for (const question of space.questions) {
      if (question.parentQuestionId && space.questions.some((item) => item.id === question.parentQuestionId)) {
        if (!selections.some((item) => item.questionId === question.parentQuestionId && item.candidateId === question.parentOptionId)) continue;
      }
      const selection = selected.get(question.id);
      if (!selection) continue;
      const option = choiceOptions(question).find((item) => item.id === selection.candidateId);
      if (!option) return { valid: false, stale: true, reason: 'candidate_not_in_space' };
      selections.push({ ...selection, label: option.label });
    }
    const normalized = this.fromSelections(space, { ...result, selections });
    if (!normalized)
      return {
        valid: false,
        stale: false,
        reason: 'decision_payload_mismatch',
      };
    if (space.domain === DECISION_DOMAIN_TOOL_ROUTING) {
      return {
        ...this.validateToolRouting(space, normalized),
        result: normalized,
      };
    }
    return { valid: selections.length > 0, stale: false, result: normalized };
  }

  /** Decisions carry IDs; only the runtime-owned candidates give those IDs executable meaning. */
  private fromSelections(space: DecisionSpace, result: DecisionResult): DecisionResult | null {
    const choice = (id: string) => result.selections.find((item) => item.questionId === id);
    const option = (id: string) => {
      const question = space.questions.find((item) => item.id === id);
      return question ? choiceOptions(question).find((item) => item.id === choice(id)?.candidateId) : undefined;
    };
    const normalized: DecisionResult = {
      ...result,
      routingAction: undefined,
      selectedToolName: undefined,
      closedArgs: undefined,
      subagentPlan: undefined,
      memoryAction: undefined,
      selectedChunkIds: undefined,
      selectedMemoryIds: undefined,
      workflowTransition: undefined,
    };
    switch (space.domain) {
      case DECISION_DOMAIN_TOOL_ROUTING: {
        normalized.routingAction = choice('routing_action')?.candidateId as DecisionResult['routingAction'];
        if (normalized.routingAction === ROUTING_ACTION_INVOKE_TOOL) {
          const tool = option('tool_choice');
          normalized.selectedToolName = tool ? String(tool.metadata?.toolName ?? tool.id.replace(/^tool:/, '')) : undefined;
        }
        break;
      }
      case DECISION_DOMAIN_TOOL_ARGS_CLOSED: {
        const args = this.closedArguments(result.selections, option);
        if (!args) return null;
        normalized.closedArgs = args;
        break;
      }
      case DECISION_DOMAIN_SUBAGENT_ROUTING: {
        const plan = this.subagentPlan(result.selections, choice('subagent_strategy')?.candidateId, option('subagent_count'));
        if (plan === null) return null;
        normalized.subagentPlan = plan;
        break;
      }
      case DECISION_DOMAIN_MEMORY_ROUTING:
        normalized.memoryAction = this.memoryAction(choice('memory_action')?.candidateId, choice('memory_scope')?.candidateId);
        if (space.questions.some((question) => question.id.startsWith('memory_entry:'))) {
          normalized.selectedMemoryIds = result.selections
            .filter((selection) => selection.questionId.startsWith('memory_entry:') && selection.candidateId.startsWith('memory:'))
            .map((selection) => selection.candidateId.slice(7));
        }
        break;
      case DECISION_DOMAIN_KNOWLEDGE_GATE:
        normalized.selectedChunkIds = result.selections
          .filter((item) => (item.questionId === 'knowledge_gate' || item.questionId.startsWith('knowledge_chunk:')) && item.candidateId.startsWith('chunk:'))
          .map((item) => item.candidateId.slice(6));
        break;
      case DECISION_DOMAIN_WORKFLOW_TRANSITION:
        normalized.workflowTransition = this.workflowTransition(option('workflow_transition'));
        break;
    }
    return this.payloadMatchesCandidates(result, normalized) ? normalized : null;
  }

  private closedArguments(selections: DecisionSelection[], option: (id: string) => DecisionCandidate | undefined): Record<string, unknown> | null {
    const args: Record<string, unknown> = {};
    for (const selection of selections) {
      if (!selection.questionId.startsWith('arg:') || selection.candidateId === ROUTING_ACTION_SYSTEM_2 || selection.candidateId === ROUTING_ACTION_UNSUPPORTED)
        continue;
      const candidate = option(selection.questionId);
      if (!candidate) return null;
      args[selection.questionId.slice(4)] =
        candidate.metadata && 'value' in candidate.metadata ? candidate.metadata.value : candidate.id.replace(/^value:/, '');
    }
    return args;
  }

  private subagentPlan(
    selections: DecisionSelection[],
    strategy: string | undefined,
    countOption: DecisionCandidate | undefined,
  ): DecisionResult['subagentPlan'] | null {
    const count = countOption ? Number(countOption.metadata?.count ?? countOption.id.replace(/^count:/, '')) : 1;
    const ids = selections
      .filter((item) => (item.questionId === 'subagent_choice' || item.questionId.startsWith('subagent_choice:')) && item.candidateId.startsWith('agent:'))
      .map((item) => item.candidateId.slice(6));
    if (
      ids.length === 0 ||
      strategy === ROUTING_ACTION_SYSTEM_2 ||
      strategy === ROUTING_ACTION_UNSUPPORTED ||
      countOption?.id === ROUTING_ACTION_SYSTEM_2 ||
      countOption?.id === ROUTING_ACTION_UNSUPPORTED
    )
      return undefined;
    if (ids.length !== count || new Set(ids).size !== ids.length) return null;
    return {
      agentIds: ids as never,
      count,
      strategy: (strategy ?? SUBAGENT_STRATEGY_PARALLEL) as NonNullable<DecisionResult['subagentPlan']>['strategy'],
    };
  }

  private memoryAction(action: string | undefined, scope: string | undefined): DecisionResult['memoryAction'] {
    if (
      !action ||
      action === ROUTING_ACTION_SYSTEM_2 ||
      action === ROUTING_ACTION_UNSUPPORTED ||
      action === MEMORY_ACTION_IGNORE ||
      !scope?.startsWith('scope:')
    )
      return undefined;
    return {
      action: action as NonNullable<DecisionResult['memoryAction']>['action'],
      scope: scope.slice(6) as NonNullable<DecisionResult['memoryAction']>['scope'],
    };
  }

  private workflowTransition(selected: DecisionCandidate | undefined): DecisionResult['workflowTransition'] {
    if (!selected || selected.id === ROUTING_ACTION_SYSTEM_2 || selected.id === ROUTING_ACTION_UNSUPPORTED) return undefined;
    return {
      kind: (selected.metadata?.kind ?? (selected.id.startsWith('step:') ? WORKFLOW_TRANSITION_CONTINUE : selected.id)) as NonNullable<
        DecisionResult['workflowTransition']
      >['kind'],
      ...(selected.id.startsWith('step:')
        ? {
            targetStepId: String(selected.metadata?.targetStepId ?? selected.id.slice(5)),
          }
        : {}),
    };
  }

  private payloadMatchesCandidates(result: DecisionResult, normalized: DecisionResult): boolean {
    for (const key of [
      'routingAction',
      'selectedToolName',
      'subagentPlan',
      'memoryAction',
      'selectedChunkIds',
      'selectedMemoryIds',
      'workflowTransition',
    ] as const) {
      if (result[key] !== undefined && !this.sameValue(result[key], normalized[key])) return false;
    }
    if (
      result.closedArgs &&
      Object.entries(result.closedArgs).some(([key, value]) => {
        if (!normalized.closedArgs || !(key in normalized.closedArgs)) return true;
        // Existing adapters can send enum labels; retain the actual candidate JSON value instead.
        return !this.sameValue(value, normalized.closedArgs[key]) && value !== String(normalized.closedArgs[key]);
      })
    )
      return false;
    return true;
  }

  private sameValue(left: unknown, right: unknown): boolean {
    const serialize = (value: unknown) =>
      JSON.stringify(value, (_key, item) =>
        item && typeof item === 'object' && !Array.isArray(item)
          ? Object.fromEntries(
              Object.keys(item)
                .sort()
                .map((key) => [key, item[key]]),
            )
          : item,
      );
    return serialize(left) === serialize(right);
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

    const drift = this.detectLiveStateDrift(domain, structural.result ?? result, liveState, context);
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
    if (
      liveState.constraints?.allowSystem2 === false &&
      (result.routingAction === ROUTING_ACTION_SYSTEM_2 || result.selections.some((selection) => selection.candidateId === ROUTING_ACTION_SYSTEM_2))
    ) {
      return { valid: false, stale: true, reason: 'system_2_not_allowed' };
    }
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
    if (result.routingAction === 'DONE' && liveState.constraints?.allowCompletion === false)
      return { valid: false, stale: true, reason: 'completion_not_allowed' };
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
      return {
        valid: false,
        stale: true,
        reason: 'tool_schema_no_longer_available',
      };
    }

    const classified = this.argumentClassification.classifyToolParameters(schema);
    for (const [paramName, value] of Object.entries(result.closedArgs)) {
      const param = classified.find((item) => item.name === paramName);
      if (!param || !param.closed) {
        return {
          valid: false,
          stale: true,
          reason: 'closed_arg_no_longer_closed',
        };
      }
      if ((param.values ?? param.enumValues) && !(param.values ?? param.enumValues ?? []).some((candidate) => this.sameValue(candidate, value))) {
        return {
          valid: false,
          stale: true,
          reason: 'closed_arg_value_not_in_enum',
        };
      }
    }

    return null;
  }

  private driftSubagentRouting(result: DecisionResult, liveState: RuntimeStateSnapshot): DecisionValidationOutcome | null {
    const selection = result.selections.find((item) => item.questionId === 'subagent_choice' && item.candidateId.startsWith('agent:'));
    const agentIds = result.subagentPlan?.agentIds ?? (selection ? [selection.candidateId.replace(/^agent:/, '')] : []);
    if (agentIds.length === 0) {
      return null;
    }
    const allowed = agentIds.every((id) => (liveState.availableAgents ?? []).some((agent) => agent.agentId === id));
    if (result.subagentPlan && (result.subagentPlan.count !== agentIds.length || agentIds.length > (liveState.constraints?.maxParallelSubagents ?? 3))) {
      return {
        valid: false,
        stale: true,
        reason: 'subagent_count_exceeds_constraints',
      };
    }
    if (!allowed) {
      return {
        valid: false,
        stale: true,
        reason: 'subagent_no_longer_available',
      };
    }
    return null;
  }

  private driftMemoryRouting(result: DecisionResult, liveState: RuntimeStateSnapshot): DecisionValidationOutcome | null {
    const selectedIds =
      result.selectedMemoryIds ??
      result.selections
        .filter((item) => item.questionId.startsWith('memory_entry:') && item.candidateId.startsWith('memory:'))
        .map((item) => item.candidateId.slice(7));
    const availableIds = new Set(
      (liveState.memoryCandidates ?? []).filter((scope) => scope.authorized).flatMap((scope) => (scope.entries ?? []).map((entry) => entry.id)),
    );
    if (selectedIds.some((id) => !availableIds.has(id)))
      return {
        valid: false,
        stale: true,
        reason: 'memory_entry_no_longer_authorized',
      };
    const selection = result.selections.find((item) => item.questionId === 'memory_scope' && item.candidateId.startsWith('scope:'));
    const scope = result.memoryAction?.scope ?? (selection ? selection.candidateId.replace(/^scope:/, '') : undefined);
    if (!scope) {
      return null;
    }
    const allowed = (liveState.memoryCandidates ?? []).some(
      (item) => item.scope === scope && item.authorized && (!result.memoryAction || (item.actions ?? ['SEARCH']).includes(result.memoryAction.action)),
    );
    if (!allowed) {
      return {
        valid: false,
        stale: true,
        reason: 'memory_scope_no_longer_authorized',
      };
    }
    return null;
  }

  private driftKnowledgeGate(result: DecisionResult, liveState: RuntimeStateSnapshot): DecisionValidationOutcome | null {
    const selectedFromSelections = result.selections
      .filter((item) => (item.questionId === 'knowledge_gate' || item.questionId.startsWith('knowledge_chunk:')) && item.candidateId.startsWith('chunk:'))
      .map((item) => item.candidateId.replace(/^chunk:/, ''));
    const chunkIds = result.selectedChunkIds ?? selectedFromSelections;
    if (chunkIds.length === 0) {
      return null;
    }
    const available = new Set((liveState.knowledgeCandidates ?? []).map((item) => String(item.chunkId)));
    const hasMissing = chunkIds.some((id) => !available.has(id));
    if (hasMissing) {
      return {
        valid: false,
        stale: true,
        reason: 'knowledge_chunk_no_longer_available',
      };
    }
    return null;
  }

  private driftWorkflowTransition(result: DecisionResult, liveState: RuntimeStateSnapshot): DecisionValidationOutcome | null {
    const selection = result.selections.find((item) => item.questionId === 'workflow_transition' && item.candidateId.startsWith('step:'));
    const targetStepId = result.workflowTransition?.targetStepId ?? (selection ? selection.candidateId.replace(/^step:/, '') : undefined);
    if (!result.workflowTransition && !targetStepId) return null;
    const allowed = (liveState.workflowTransitions ?? []).some(
      (item) => item.targetStepId === targetStepId && (!result.workflowTransition || item.kind === result.workflowTransition.kind),
    );
    if (!allowed) {
      return {
        valid: false,
        stale: true,
        reason: 'workflow_target_no_longer_allowed',
      };
    }
    return null;
  }

  private validateToolRouting(space: DecisionSpace, result: DecisionResult): DecisionValidationOutcome {
    const routingSelection = result.selections.find((item) => item.questionId === 'routing_action');
    if (!routingSelection) {
      return { valid: false, stale: false, reason: 'missing_routing_action' };
    }

    const routingQuestion = space.questions.find((item) => item.id === 'routing_action');
    const routingCandidate = routingQuestion ? choiceOptions(routingQuestion).find((item) => item.id === routingSelection.candidateId) : undefined;
    if (!routingCandidate) {
      return {
        valid: false,
        stale: true,
        reason: 'routing_candidate_not_in_space',
      };
    }

    const routingAction = routingCandidate.id as RoutingAction;
    return routingAction === ROUTING_ACTION_INVOKE_TOOL
      ? this.validateInvokedTool(space, result, routingAction)
      : { valid: true, stale: false, routingAction };
  }

  private validateInvokedTool(space: DecisionSpace, result: DecisionResult, routingAction: RoutingAction): DecisionValidationOutcome {
    const toolSelection = result.selections.find((item) => item.questionId === 'tool_choice');
    if (!toolSelection) return { valid: false, stale: false, reason: 'missing_tool_choice', routingAction };
    const toolQuestion = space.questions.find((item) => item.id === 'tool_choice');
    const toolCandidate = toolQuestion ? choiceOptions(toolQuestion).find((item) => item.id === toolSelection.candidateId) : undefined;
    if (!toolCandidate) return { valid: false, stale: true, reason: 'tool_candidate_not_in_space', routingAction };
    return {
      valid: true,
      stale: false,
      routingAction,
      selectedToolName: (toolCandidate.metadata?.toolName as string | undefined) ?? result.selectedToolName,
    };
  }
}
