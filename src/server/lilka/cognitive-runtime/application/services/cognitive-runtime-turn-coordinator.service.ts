import { Injectable } from '@nestjs/common';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { ToolParametersSchema } from '@/server/lilka/tools/domain/types/tool.types';
import { DecisionMode } from '@/server/shared/enums/cognitive-runtime/decision-mode.enum';
import { withDecisionDeadline } from '../../domain/services/decision-deadline';
import { DecisionMaterializationService } from '../../domain/services/decision-materialization.service';
import { DecisionOrchestratorService } from '../../domain/services/decision-orchestrator.service';
import { shouldUseSystem1 } from '../../domain/services/execution-strategy';
import {
  DECISION_DOMAIN_KNOWLEDGE_GATE,
  DECISION_DOMAIN_TOOL_ROUTING,
  DECISION_DOMAIN_WORKFLOW_TRANSITION,
  type MaterializedToolRouting,
  type MemoryRoutingPlan,
  type MemoryScopeCandidate,
  type RoutingAction,
  type RuntimeArtifactSummary,
  type RuntimeConstraints,
  type ShadowDecisionRecord,
  type SubagentCandidate,
  type SubagentRoutingPlan,
  type WorkflowTransitionCandidate,
  type WorkflowTransitionPlan,
} from '../../domain/types/decision.types';
import { DecisionTelemetryService } from './decision-telemetry.service';

export type TurnPrepareInput = {
  agent: AgentEntity;
  goal?: string;
  availableTools: Array<{ name: string; description: string }>;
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
  routingAction?: RoutingAction;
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

  constructor(
    private readonly orchestrator: DecisionOrchestratorService,
    private readonly telemetry: DecisionTelemetryService,
  ) {}

  shouldParticipate(agent: AgentEntity): boolean {
    return shouldUseSystem1(agent) && this.orchestrator.shouldParticipate(agent);
  }

  async prepareTurn(input: TurnPrepareInput): Promise<TurnPrepareResult> {
    if (!this.shouldParticipate(input.agent)) {
      return { shadowRecords: [] };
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
    let materializedToolRouting: MaterializedToolRouting | undefined;
    let prefilledToolArgs: Record<string, unknown> | undefined;
    let gatedKnowledgeChunkIds: string[] | undefined;
    let materializedWorkflowTransition: WorkflowTransitionPlan | undefined;
    let selectedToolName: string | undefined;
    let routingAction: RoutingAction | undefined;
    let materializedSubagentRouting: SubagentRoutingPlan | undefined;
    let materializedMemoryRouting: MemoryRoutingPlan | undefined;

    for (const domain of this.orchestrator.orderedDomains(input.agent)) {
      const outcome = await this.orchestrator.runDomainCycle({
        agent: input.agent,
        domain,
        state: enrichedState,
        traceId: input.traceId,
        modelCallId: input.modelCallId,
        abortSignal: input.abortSignal,
        context: { selectedToolName },
        refreshState,
      });

      if (outcome) enrichedState = outcome.state;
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
        finalState = await withDecisionDeadline(refreshState, input.agent.decisionPolicy?.inlineTimeoutMs, input.abortSignal);
        input.abortSignal?.throwIfAborted();
      } catch (error) {
        input.abortSignal?.throwIfAborted();
        await this.telemetry.recordError({
          traceId: input.traceId,
          modelCallId: input.modelCallId,
          code: 'decision_capability_refresh_failed',
          message: error instanceof Error ? error.message : String(error),
        });
        return { shadowRecords };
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
        await this.telemetry.recordFallbackSystem2({
          traceId: input.traceId,
          modelCallId: input.modelCallId,
          domain: changed.domain,
          trigger: 'state_changed_after_domain',
        });
        return { shadowRecords };
      }
    }

    return {
      routingAction,
      materializedToolRouting,
      prefilledToolArgs,
      gatedKnowledgeChunkIds,
      materializedWorkflowTransition,
      materializedMemoryRouting,
      materializedSubagentRouting,
      shadowRecords,
    };
  }

  async finalizeShadow(input: TurnFinalizeInput): Promise<void> {
    if (input.agent.decisionMode !== DecisionMode.SHADOW) return;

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
