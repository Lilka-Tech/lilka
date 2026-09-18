import { Injectable } from '@nestjs/common';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { ToolParametersSchema } from '@/server/lilka/tools/domain/types/tool.types';
import { DecisionMode } from '@/server/shared/enums/cognitive-runtime/decision-mode.enum';
import { DecisionMaterializationService } from '../../domain/services/decision-materialization.service';
import { DecisionOrchestratorService } from '../../domain/services/decision-orchestrator.service';
import {
  DECISION_DOMAIN_KNOWLEDGE_GATE,
  DECISION_DOMAIN_TOOL_ROUTING,
  DECISION_DOMAIN_WORKFLOW_TRANSITION,
  type MaterializedToolRouting,
  type MemoryScopeCandidate,
  type ShadowDecisionRecord,
  type SubagentCandidate,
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
};

export type TurnPrepareResult = {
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
    return this.orchestrator.shouldParticipate(agent);
  }

  async prepareTurn(input: TurnPrepareInput): Promise<TurnPrepareResult> {
    if (!this.orchestrator.shouldParticipate(input.agent)) {
      return { shadowRecords: [] };
    }

    const state = this.orchestrator.buildState({
      agent: input.agent,
      goal: input.goal,
      availableTools: input.availableTools,
      availableAgents: input.availableAgents,
      memoryCandidates: input.memoryCandidates,
      conversationId: input.conversationId,
      taskId: input.taskId,
      stepId: input.stepId,
      agencyId: input.agencyId,
      projectId: input.projectId,
      modelCallId: input.modelCallId,
      toolPermissionCount: input.toolPermissionCount,
    });

    const enrichedState = {
      ...state,
      toolArgumentSchemas: input.toolArgumentSchemas,
      availableAgents: input.availableAgents ?? state.availableAgents,
      memoryCandidates: input.memoryCandidates ?? state.memoryCandidates,
      knowledgeCandidates: input.knowledgeCandidates,
      workflowTransitions: input.workflowTransitions,
    };

    const shadowRecords: ShadowDecisionRecord[] = [];
    let materializedToolRouting: MaterializedToolRouting | undefined;
    let prefilledToolArgs: Record<string, unknown> | undefined;
    let gatedKnowledgeChunkIds: string[] | undefined;
    let materializedWorkflowTransition: WorkflowTransitionPlan | undefined;
    let selectedToolName: string | undefined;

    for (const domain of this.orchestrator.orderedDomains(input.agent)) {
      const outcome = await this.orchestrator.runDomainCycle({
        agent: input.agent,
        domain,
        state: enrichedState,
        traceId: input.traceId,
        modelCallId: input.modelCallId,
        abortSignal: input.abortSignal,
        context: { selectedToolName },
      });

      if (!outcome?.result || !outcome.space) continue;

      shadowRecords.push({
        result: outcome.result,
        space: outcome.space,
        state: enrichedState,
        domain: outcome.domain,
      });

      if (outcome.domain === DECISION_DOMAIN_TOOL_ROUTING && outcome.result.selectedToolName) {
        selectedToolName = outcome.result.selectedToolName;
        if (outcome.materialized) {
          materializedToolRouting = this.materialization.applyToolRouting(outcome.result) ?? undefined;
        }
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

    return { materializedToolRouting, prefilledToolArgs, gatedKnowledgeChunkIds, materializedWorkflowTransition, shadowRecords };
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
