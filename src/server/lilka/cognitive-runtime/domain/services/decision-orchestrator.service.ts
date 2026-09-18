import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { DecisionMode } from '@/server/shared/enums/cognitive-runtime/decision-mode.enum';
import { DecisionModelRegistryService } from '../../application/services/decision-model-registry.service';
import { DecisionTelemetryService } from '../../application/services/decision-telemetry.service';
import {
  type DecisionDivergence,
  type DecisionResult,
  ROUTING_ACTION_INVOKE_TOOL,
  type RuntimeStateSnapshot,
  type ShadowDecisionRecord,
} from '../types/decision.types';
import { DecisionCandidateBuilderService } from './decision-candidate-builder.service';
import { DecisionValidationService } from './decision-validation.service';
import { RuntimeStateBuilderService } from './runtime-state-builder.service';

export type ShadowDecisionContext = {
  agent: AgentEntity;
  goal?: string;
  availableTools: Array<{ name: string; description: string }>;
  conversationId?: string;
  taskId?: string;
  projectId?: string;
  modelCallId?: string;
  traceId?: string | null;
  toolPermissionCount: number;
  abortSignal?: AbortSignal;
};

@Injectable()
export class DecisionOrchestratorService {
  private readonly validation = new DecisionValidationService();

  constructor(
    private readonly runtimeStateBuilder: RuntimeStateBuilderService,
    private readonly candidateBuilder: DecisionCandidateBuilderService,
    private readonly registry: DecisionModelRegistryService,
    private readonly telemetry: DecisionTelemetryService,
    @InjectPinoLogger(DecisionOrchestratorService.name)
    private readonly logger: PinoLogger,
  ) {}

  private readonly defaultTimeoutMs = 2_000;

  shouldRunShadow(agent: AgentEntity): boolean {
    return agent.decisionMode === DecisionMode.SHADOW && Boolean(agent.decisionModelId);
  }

  buildState(input: Omit<ShadowDecisionContext, 'traceId' | 'abortSignal'>): RuntimeStateSnapshot {
    return this.runtimeStateBuilder.build({
      agent: input.agent,
      goal: input.goal,
      availableTools: input.availableTools,
      conversationId: input.conversationId,
      taskId: input.taskId,
      projectId: input.projectId,
      modelCallId: input.modelCallId,
      toolPermissionCount: input.toolPermissionCount,
    });
  }

  async runShadowDecision(context: ShadowDecisionContext): Promise<ShadowDecisionRecord | null> {
    if (!this.shouldRunShadow(context.agent) || !context.agent.decisionModelId) {
      return null;
    }

    const resolved = await this.registry.resolve(context.agent.decisionModelId);
    if (!resolved) {
      await this.telemetry.recordError({
        traceId: context.traceId,
        modelCallId: context.modelCallId,
        code: 'decision_model_not_found',
        message: `Decision model ${context.agent.decisionModelId} not found`,
      });
      return null;
    }

    const state = this.buildState(context);
    const space = this.candidateBuilder.buildToolRoutingSpace(state);

    await this.telemetry.recordRequested({
      traceId: context.traceId,
      modelCallId: context.modelCallId,
      domain: space.domain,
      backend: resolved.entity.backendKind,
      state,
      space,
    });

    let result: DecisionResult;
    try {
      result = await resolved.adapter.decide({
        domain: space.domain,
        state,
        space,
        backendConfig: resolved.entity.config ?? undefined,
        externalModelId: resolved.entity.externalModelId,
        apiKey: resolved.apiKey,
        timeoutMs: this.defaultTimeoutMs,
        abortSignal: context.abortSignal,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'unknown_error';
      this.logger.warn(`Shadow decision failed: ${message}`);
      await this.telemetry.recordError({
        traceId: context.traceId,
        modelCallId: context.modelCallId,
        code: 'decision_invoke_failed',
        message,
      });
      return null;
    }

    const validation = this.validation.validate(space, result, space.candidateSetVersion);
    if (validation.stale) {
      result = { ...result, stale: true };
      await this.telemetry.recordStale({
        traceId: context.traceId,
        modelCallId: context.modelCallId,
        reason: validation.reason ?? 'stale',
        expectedVersion: space.candidateSetVersion,
        actualVersion: space.candidateSetVersion,
      });
    }

    await this.telemetry.recordCompleted({
      traceId: context.traceId,
      modelCallId: context.modelCallId,
      result,
      space,
      state,
    });

    return { result, space, state, domain: space.domain };
  }

  compareWithActualTool(shadow: ShadowDecisionRecord, actualToolName?: string | null): DecisionDivergence {
    const shadowRoutingAction = shadow.result.routingAction;
    const shadowToolName =
      shadow.result.selectedToolName ??
      (shadowRoutingAction === ROUTING_ACTION_INVOKE_TOOL ? shadow.result.selections.find((item) => item.questionId === 'tool_choice')?.label : undefined);

    const match =
      shadowRoutingAction === ROUTING_ACTION_INVOKE_TOOL ? Boolean(actualToolName && shadowToolName && actualToolName === shadowToolName) : !actualToolName;

    return {
      domain: shadow.space.domain,
      shadowRoutingAction,
      shadowToolName,
      actualToolName: actualToolName ?? undefined,
      match,
    };
  }
}
