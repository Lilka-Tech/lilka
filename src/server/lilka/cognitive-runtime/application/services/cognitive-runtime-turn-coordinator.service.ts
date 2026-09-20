import { Injectable } from '@nestjs/common';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { DecisionMode } from '@/server/shared/enums/cognitive-runtime/decision-mode.enum';
import { isToolNameAllowedByFilter } from '@/server/shared/helpers/cognitive-tool-filter.helper';
import type { ToolParametersSchema } from '@/server/shared/types/tool-parameters-schema';
import { ArgumentClassificationService } from '../../domain/services/argument-classification.service';
import { CognitiveOperationUnsupportedError } from '../../domain/services/cognitive-operation-error';
import { DECISION_OPERATION } from '../../domain/services/cognitive-policy';
import { withDecisionDeadline } from '../../domain/services/decision-deadline';
import { DecisionMaterializationService } from '../../domain/services/decision-materialization.service';
import { DecisionOrchestratorService } from '../../domain/services/decision-orchestrator.service';
import { hasDecisionCapabilities, isDecisionOnly, permitsOpenExecution } from '../../domain/services/execution-strategy';
import type { CognitiveOperation } from '../../domain/types/cognitive-policy.types';
import {
  DECISION_DOMAIN_KNOWLEDGE_GATE,
  DECISION_DOMAIN_TOOL_ROUTING,
  DECISION_DOMAIN_WORKFLOW_TRANSITION,
  type DecisionDomain,
  type MaterializedToolRouting,
  type MemoryRoutingPlan,
  type MemoryScopeCandidate,
  ROUTING_ACTION_DELEGATE,
  ROUTING_ACTION_DONE,
  ROUTING_ACTION_UNSUPPORTED,
  type RoutingAction,
  type RuntimeArtifactSummary,
  type RuntimeConstraints,
  type RuntimeStateSnapshot,
  type ShadowDecisionRecord,
  type SubagentCandidate,
  type SubagentRoutingPlan,
  type WorkflowTransitionCandidate,
  type WorkflowTransitionPlan,
} from '../../domain/types/decision.types';
import { DecisionTelemetryService } from './decision-telemetry.service';

export type TurnPrepareInput = {
  agent: AgentEntity;
  /** Context preparation invokes only its authorized decision domain, never the main loop. */
  domains?: DecisionDomain[];
  operationOverride?: { domain: 'knowledge_gate'; operation: 'context_selection' };
  goal?: string;
  availableTools: Array<{ name: string; description: string; selectionPath?: 'delegation' }>;
  toolArgumentSchemas?: Record<string, ToolParametersSchema>;
  availableAgents?: SubagentCandidate[];
  memoryCandidates?: MemoryScopeCandidate[];
  knowledgeCandidates?: NonNullable<ShadowDecisionRecord['state']['knowledgeCandidates']>;
  workflowTransitions?: WorkflowTransitionCandidate[];
  conversationId?: string;
  taskId?: string;
  stepId?: string;
  agencyId?: string;
  projectId?: string;
  modelCallId?: string;
  traceId?: string | null;
  toolPermissionCount: number;
  abortSignal?: AbortSignal;
  constraints?: RuntimeConstraints;
  artifacts?: RuntimeArtifactSummary[];
  /** Refresh effective capabilities after inference, before materialization. */
  refreshCapabilities?: () => Promise<
    Pick<TurnPrepareInput, 'availableTools' | 'toolArgumentSchemas' | 'toolPermissionCount' | 'availableAgents' | 'memoryCandidates' | 'workflowTransitions'>
  >;
};

export type TurnPrepareResult = {
  escalationOperation?: CognitiveOperation;
  routingAction?: RoutingAction;
  /** A closed-world execution must stop instead of invoking a generative fallback. */
  unsupportedReason?: string;
  materializedSubagentRouting?: SubagentRoutingPlan;
  materializedMemoryRouting?: MemoryRoutingPlan;
  materializedToolRouting?: MaterializedToolRouting;
  prefilledToolArgs?: Record<string, unknown>;
  /**
   * Chunk ids the `knowledge_gate` domain chose to keep in generative context. Only the ids are
   * exposed here (not rendered content/citations) because this coordinator only knows about
   * `KnowledgeChunkCandidate` (id/score/title); `KnowledgeContextAdapter` owns the full retrieval
   * result and is responsible for filtering it down and formatting citation markers.
   */
  gatedKnowledgeChunkIds?: string[];
  gatedMemoryEntryIds?: string[];
  materializedWorkflowTransition?: WorkflowTransitionPlan;
  shadowRecords: ShadowDecisionRecord[];
};

export type TurnFinalizeInput = {
  agent: AgentEntity;
  shadowRecords: ShadowDecisionRecord[];
  actualToolName?: string | null;
  traceId?: string | null;
  modelCallId?: string;
};

@Injectable()
export class CognitiveRuntimeTurnCoordinator {
  private readonly materialization = new DecisionMaterializationService();
  private readonly argumentClassification = new ArgumentClassificationService();

  constructor(
    private readonly orchestrator: DecisionOrchestratorService,
    private readonly telemetry: DecisionTelemetryService,
  ) {}

  shouldParticipate(agent: AgentEntity): boolean {
    return hasDecisionCapabilities(agent) && this.orchestrator.shouldParticipate(agent);
  }

  async prepareTurn(input: TurnPrepareInput): Promise<TurnPrepareResult> {
    const policy = input.agent.cognitivePolicy;
    const closed = policy
      ? !permitsOpenExecution(policy) || input.constraints?.allowSystem2 === false
      : isDecisionOnly(input.agent) || input.constraints?.allowSystem2 === false;
    if (!this.shouldParticipate(input.agent) || (!policy && closed && input.agent.decisionMode !== DecisionMode.AUTHORITY)) {
      return closed
        ? {
            routingAction: ROUTING_ACTION_UNSUPPORTED,
            unsupportedReason: 'system_1_unavailable',
            shadowRecords: [],
          }
        : { shadowRecords: [] };
    }

    let currentInput = input;
    const buildState = () => this.orchestrator.buildState(currentInput);
    const refreshCapabilities = input.refreshCapabilities;
    const refreshState = refreshCapabilities
      ? async () => {
          currentInput = { ...currentInput, ...(await refreshCapabilities()) };
          return buildState();
        }
      : undefined;
    let enrichedState = buildState();

    const shadowRecords: ShadowDecisionRecord[] = [];
    const unsupported = (reason: string): TurnPrepareResult => ({
      routingAction: ROUTING_ACTION_UNSUPPORTED,
      unsupportedReason: reason,
      shadowRecords,
    });
    let materializedToolRouting: MaterializedToolRouting | undefined;
    let prefilledToolArgs: Record<string, unknown> | undefined;
    let gatedKnowledgeChunkIds: string[] | undefined;
    let gatedMemoryEntryIds: string[] | undefined;
    let materializedWorkflowTransition: WorkflowTransitionPlan | undefined;
    let selectedToolName: string | undefined;
    let routingAction: RoutingAction | undefined;
    let materializedSubagentRouting: SubagentRoutingPlan | undefined;
    let materializedMemoryRouting: MemoryRoutingPlan | undefined;

    for (const domain of input.operationOverride ? [input.operationOverride.domain] : this.orchestrator.orderedDomains(input.agent)) {
      if (input.domains && !input.domains.includes(domain)) continue;
      // Explicit workflow selection happens only at an actual handoff boundary.
      if (
        policy &&
        domain === 'workflow_transition' &&
        selectedToolName !== 'send_task' &&
        !(routingAction === ROUTING_ACTION_DONE && enrichedState.availableTools.some((tool) => tool.name === 'send_task'))
      )
        continue;
      if (policy && domain === 'tool_args_closed' && materializedWorkflowTransition && selectedToolName === 'send_task') continue;
      if ((closed || policy) && !this.isClosedDomainApplicable(domain, enrichedState, selectedToolName, routingAction)) continue;
      const outcome = await this.orchestrator.runDomainCycle({
        agent: input.agent,
        domain,
        operationOverride: input.operationOverride,
        state: enrichedState,
        traceId: input.traceId,
        modelCallId: input.modelCallId,
        abortSignal: input.abortSignal,
        context: { selectedToolName },
        refreshState,
      });

      if (outcome) enrichedState = outcome.state;
      if (outcome?.escalationOperation)
        return {
          escalationOperation: outcome.escalationOperation,
          shadowRecords,
        };
      if (!policy && closed && (!outcome || outcome.unsupportedReason || outcome.fallbackSystem2 || outcome.shadowOnly)) {
        return unsupported(outcome?.unsupportedReason ?? 'system_1_unavailable');
      }
      if (!outcome?.result || !outcome.space) continue;

      shadowRecords.push({
        result: outcome.result,
        space: outcome.space,
        state: enrichedState,
        domain: outcome.domain,
      });

      if (outcome.domain === DECISION_DOMAIN_TOOL_ROUTING && !outcome.shadowOnly && !outcome.fallbackSystem2) {
        routingAction = outcome.result.routingAction;
      }
      if (outcome.domain === DECISION_DOMAIN_TOOL_ROUTING && !outcome.fallbackSystem2 && outcome.result.selectedToolName) {
        selectedToolName = outcome.result.selectedToolName;
        const toolFilter = input.agent.cognitivePolicy?.toolFilter;
        if (toolFilter && !isToolNameAllowedByFilter(selectedToolName, toolFilter)) {
          if (policy) throw new CognitiveOperationUnsupportedError('tool_selection', 'tool_denied_by_project_policy');
          return unsupported('tool_denied_by_project_policy');
        }
        if (closed) {
          const schema = enrichedState.toolArgumentSchemas?.[selectedToolName];
          if (!schema) return unsupported('tool_schema_unavailable');
          if (this.argumentClassification.openRequiredParameters(schema).length) {
            if (policy) throw new CognitiveOperationUnsupportedError('tool_arguments', 'open_arguments');
            return unsupported('open_arguments');
          }
        }
        if (outcome.materialized) {
          materializedToolRouting = this.materialization.applyToolRouting(outcome.result) ?? undefined;
        }
      }

      if (outcome.domain === 'subagent_routing' && outcome.materialized) {
        materializedSubagentRouting = this.materialization.applySubagentRouting(outcome.result, enrichedState.constraints?.maxParallelSubagents) ?? undefined;
      }
      if (outcome.domain === 'memory_routing' && outcome.materialized) {
        materializedMemoryRouting = this.materialization.applyMemoryRouting(outcome.result) ?? undefined;
      }
      if (outcome.domain === 'memory_routing' && !outcome.shadowOnly && !outcome.fallbackSystem2 && outcome.result.selectedMemoryIds) {
        gatedMemoryEntryIds = outcome.result.selectedMemoryIds;
      }

      if (outcome.domain === 'tool_args_closed' && outcome.materialized) {
        prefilledToolArgs = this.materialization.applyClosedArgs(outcome.result);
      }

      // `tryMaterialize` in the orchestrator has no AUTHORITY branch for `knowledge_gate` (it is a
      // filter, not an action to apply), so gate on "did not fall back to System 2" — same rule the
      // `tool_args_closed` branch above uses — rather than the `materialized` flag.
      if (outcome.domain === DECISION_DOMAIN_KNOWLEDGE_GATE && !outcome.shadowOnly && !outcome.fallbackSystem2) {
        gatedKnowledgeChunkIds = outcome.result.selectedChunkIds ?? [];
      }

      if (outcome.domain === DECISION_DOMAIN_WORKFLOW_TRANSITION && outcome.materialized) {
        materializedWorkflowTransition = this.materialization.applyWorkflowTransition(outcome.result) ?? undefined;
      }
    }

    // A later domain can await I/O too. Never return an earlier action after capabilities drifted.
    if (refreshState) {
      let finalState: ReturnType<typeof buildState>;
      try {
        finalState = await withDecisionDeadline(refreshState, policy?.routes.loop?.timeoutMs ?? input.agent.decisionPolicy?.inlineTimeoutMs, input.abortSignal);
        input.abortSignal?.throwIfAborted();
      } catch (error) {
        input.abortSignal?.throwIfAborted();
        await this.telemetry.recordError({
          traceId: input.traceId,
          modelCallId: input.modelCallId,
          code: 'decision_capability_refresh_failed',
          message: error instanceof Error ? error.message : String(error),
        });
        if (policy) {
          await this.telemetry.recordCognitiveOperation({
            traceId: input.traceId,
            modelCallId: input.modelCallId,
            operation: 'loop',
            source: 'explicit',
            outcome: 'rejected',
            reason: 'decision_capability_refresh_failed',
          });
          throw new CognitiveOperationUnsupportedError('loop', 'decision_capability_refresh_failed');
        }
        return closed ? unsupported('decision_capability_refresh_failed') : { shadowRecords };
      }
      const changed = shadowRecords.find((record) => record.state.stateVersion !== finalState.stateVersion);
      if (changed) {
        await this.telemetry.recordStale({
          traceId: input.traceId,
          modelCallId: input.modelCallId,
          reason: 'state_changed_after_domain',
          expectedVersion: changed.state.stateVersion,
          actualVersion: finalState.stateVersion,
        });
        if (policy) {
          const operation = DECISION_OPERATION[changed.domain];
          await this.telemetry.recordCognitiveOperation({
            traceId: input.traceId,
            modelCallId: input.modelCallId,
            operation,
            source: 'explicit',
            outcome: 'rejected',
            reason: 'state_changed_after_domain',
          });
          throw new CognitiveOperationUnsupportedError(operation, 'state_changed_after_domain');
        }
        if (!closed)
          await this.telemetry.recordFallbackSystem2({
            traceId: input.traceId,
            modelCallId: input.modelCallId,
            domain: changed.domain,
            trigger: 'state_changed_after_domain',
          });
        return closed ? unsupported('state_changed_after_domain') : { shadowRecords };
      }
    }

    return {
      routingAction,
      materializedToolRouting,
      prefilledToolArgs,
      gatedKnowledgeChunkIds,
      gatedMemoryEntryIds,
      materializedWorkflowTransition,
      materializedMemoryRouting,
      materializedSubagentRouting,
      shadowRecords,
    };
  }

  private isClosedDomainApplicable(domain: DecisionDomain, state: RuntimeStateSnapshot, selectedToolName?: string, routingAction?: RoutingAction): boolean {
    switch (domain) {
      case 'knowledge_gate':
        return Boolean(state.knowledgeCandidates?.length);
      case 'memory_routing':
        return Boolean(state.memoryCandidates?.some((candidate) => candidate.authorized));
      case 'workflow_transition':
        return Boolean(state.workflowTransitions?.length);
      case 'subagent_routing':
        return routingAction === ROUTING_ACTION_DELEGATE && Boolean(state.availableAgents?.length);
      case 'tool_args_closed': {
        if (!selectedToolName || routingAction === ROUTING_ACTION_DONE) return false;
        const schema = state.toolArgumentSchemas?.[selectedToolName];
        return Boolean(schema && this.argumentClassification.classifyToolParameters(schema).some((parameter) => parameter.closed));
      }
      default:
        return true;
    }
  }

  async finalizeShadow(input: TurnFinalizeInput): Promise<void> {
    if (input.agent.cognitivePolicy || input.agent.decisionMode !== DecisionMode.SHADOW) return;

    const toolShadow = input.shadowRecords.find((record) => record.domain === DECISION_DOMAIN_TOOL_ROUTING);
    if (!toolShadow) return;

    const divergence = this.orchestrator.compareWithActualTool(toolShadow, input.actualToolName ?? null);
    await this.telemetry.recordShadowDivergence({
      traceId: input.traceId,
      modelCallId: input.modelCallId,
      shadow: toolShadow,
      divergence,
    });
  }
}
