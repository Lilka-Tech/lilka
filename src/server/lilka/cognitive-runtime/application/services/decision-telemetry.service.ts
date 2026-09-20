import { Injectable, Optional } from '@nestjs/common';
import { ExecutionTraceService } from '@/server/lilka/execution-traces/application/services/execution-trace.service';
import { publishCognitiveOperation } from '@/server/shared/modules/ai/cognitive-operation-events';
import type { CognitiveOperationPayload } from '@/server/shared/types/cognitive-operation-event';
import type { DecisionDivergence, DecisionResult, DecisionSpace, RuntimeStateSnapshot, ShadowDecisionRecord } from '../../domain/types/decision.types';

@Injectable()
export class DecisionTelemetryService {
  constructor(@Optional() private readonly executionTraces?: ExecutionTraceService) {}

  async recordCognitiveOperation(input: CognitiveOperationPayload & { traceId?: string | null; modelCallId?: string }): Promise<void> {
    const { traceId, modelCallId, ...audit } = input;
    const { eventId, payload } = publishCognitiveOperation(audit);
    if (!traceId || !this.executionTraces) return;
    await this.executionTraces.appendExecutionEvent(traceId, {
      type: 'cognitive.operation',
      modelCallId: modelCallId ?? null,
      idempotencyKey: `cognitive:${eventId}`,
      payload: { ...payload, eventId },
    });
  }

  async recordRequested(input: {
    traceId?: string | null;
    modelCallId?: string;
    domain: string;
    backend: string;
    state: RuntimeStateSnapshot;
    space: DecisionSpace;
  }): Promise<void> {
    if (!input.traceId || !this.executionTraces) return;
    await this.executionTraces.appendExecutionEvent(input.traceId, {
      type: 'decision.requested',
      modelCallId: input.modelCallId ?? null,
      payload: {
        domain: input.domain,
        backend: input.backend,
        stateVersion: input.state.stateVersion,
        candidateSetVersion: input.space.candidateSetVersion,
        toolCount: input.state.availableTools.length,
      },
    });
  }

  async recordCompleted(input: {
    traceId?: string | null;
    modelCallId?: string;
    result: DecisionResult;
    space: DecisionSpace;
    state: RuntimeStateSnapshot;
  }): Promise<void> {
    if (!input.traceId || !this.executionTraces) return;
    await this.executionTraces.appendExecutionEvent(input.traceId, {
      type: 'decision.completed',
      modelCallId: input.modelCallId ?? null,
      payload: {
        domain: input.result.domain,
        backend: input.result.backend,
        durationMs: input.result.durationMs,
        confidence: input.result.confidence ?? null,
        routingAction: input.result.routingAction ?? null,
        selectedToolName: input.result.selectedToolName ?? null,
        stateVersion: input.state.stateVersion,
        candidateSetVersion: input.space.candidateSetVersion,
        stale: input.result.stale ?? false,
        fanOutUsed: input.result.fanOutUsed ?? false,
        ...(input.result.operationalResult ? { operationalResult: input.result.operationalResult } : {}),
        selections: input.result.selections.map((item) => ({
          questionId: item.questionId,
          candidateId: item.candidateId,
          probability: item.probability ?? null,
          ...(item.confidence !== undefined ? { confidence: item.confidence } : {}),
        })),
      },
    });
  }

  async recordError(input: { traceId?: string | null; modelCallId?: string; code: string; message: string }): Promise<void> {
    if (!input.traceId || !this.executionTraces) return;
    await this.executionTraces.appendExecutionEvent(input.traceId, {
      type: 'decision.error',
      modelCallId: input.modelCallId ?? null,
      payload: { code: input.code, message: input.message.slice(0, 200) },
    });
  }

  async recordStale(input: { traceId?: string | null; modelCallId?: string; reason: string; expectedVersion: string; actualVersion: string }): Promise<void> {
    if (!input.traceId || !this.executionTraces) return;
    await this.executionTraces.appendExecutionEvent(input.traceId, {
      type: 'decision.stale',
      modelCallId: input.modelCallId ?? null,
      payload: {
        reason: input.reason,
        expectedVersion: input.expectedVersion,
        actualVersion: input.actualVersion,
      },
    });
  }

  async recordFallbackSystem2(input: { traceId?: string | null; modelCallId?: string; domain: string; trigger: string }): Promise<void> {
    if (!input.traceId || !this.executionTraces) return;
    await this.executionTraces.appendExecutionEvent(input.traceId, {
      type: 'decision.fallback.system2',
      modelCallId: input.modelCallId ?? null,
      payload: { domain: input.domain, trigger: input.trigger },
    });
  }

  async recordAuthorityMaterialized(input: { traceId?: string | null; modelCallId?: string; domain: string }): Promise<void> {
    if (!input.traceId || !this.executionTraces) return;
    await this.executionTraces.appendExecutionEvent(input.traceId, {
      type: 'decision.authority.materialized',
      modelCallId: input.modelCallId ?? null,
      payload: { domain: input.domain },
    });
  }

  async recordAuthoritySkipped(input: { traceId?: string | null; modelCallId?: string; domain: string; reason: string }): Promise<void> {
    if (!input.traceId || !this.executionTraces) return;
    await this.executionTraces.appendExecutionEvent(input.traceId, {
      type: 'decision.authority.skipped',
      modelCallId: input.modelCallId ?? null,
      payload: { domain: input.domain, reason: input.reason },
    });
  }

  async recordShadowDivergence(input: {
    traceId?: string | null;
    modelCallId?: string;
    shadow: ShadowDecisionRecord;
    divergence: DecisionDivergence;
  }): Promise<void> {
    if (!input.traceId || !this.executionTraces) return;
    await this.executionTraces.appendExecutionEvent(input.traceId, {
      type: 'decision.shadow.divergence',
      modelCallId: input.modelCallId ?? null,
      payload: {
        match: input.divergence.match,
        shadowRoutingAction: input.divergence.shadowRoutingAction ?? null,
        shadowToolName: input.divergence.shadowToolName ?? null,
        actualToolName: input.divergence.actualToolName ?? null,
        confidence: input.shadow.result.confidence ?? null,
      },
    });
  }
}
