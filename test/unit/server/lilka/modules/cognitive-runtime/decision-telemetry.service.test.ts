import { describe, expect, test } from 'bun:test';
import { DecisionTelemetryService } from '@/server/lilka/cognitive-runtime/application/services/decision-telemetry.service';
import {
  DECISION_DOMAIN_TOOL_ROUTING,
  type DecisionDivergence,
  type DecisionResult,
  type DecisionSpace,
  ROUTING_ACTION_INVOKE_TOOL,
  type RuntimeStateSnapshot,
  type ShadowDecisionRecord,
} from '@/server/lilka/cognitive-runtime/domain/types/decision.types';
import type { ExecutionTraceService } from '@/server/lilka/execution-traces/application/services/execution-trace.service';
import { DecisionBackendKind } from '@/server/shared/enums/cognitive-runtime/decision-backend-kind.enum';

type RecordedEvent = { traceId: string; type: string; modelCallId: string | null; payload: Record<string, unknown> };

function createFakeExecutionTraces() {
  const events: RecordedEvent[] = [];
  const fake = {
    appendExecutionEvent: async (traceId: string, input: { type: string; modelCallId?: string | null; payload: Record<string, unknown> }) => {
      events.push({ traceId, type: input.type, modelCallId: input.modelCallId ?? null, payload: input.payload });
      return {} as never;
    },
  };
  return { events, executionTraces: fake as unknown as ExecutionTraceService };
}

const baseState: RuntimeStateSnapshot = {
  stateVersion: 'state-v1',
  availableTools: [{ name: 'grep', description: 'search' }],
  permissions: { toolUseMode: 'direct', toolPermissionCount: 1 },
};

const baseSpace: DecisionSpace = {
  domain: DECISION_DOMAIN_TOOL_ROUTING,
  candidateSetVersion: 'space-v1',
  questions: [],
};

const baseResult: DecisionResult = {
  domain: DECISION_DOMAIN_TOOL_ROUTING,
  selections: [{ questionId: 'q1', candidateId: 'grep', label: 'grep', probability: 0.92 }],
  routingAction: ROUTING_ACTION_INVOKE_TOOL,
  selectedToolName: 'grep',
  backend: DecisionBackendKind.FAKE,
  durationMs: 12,
};

describe('DecisionTelemetryService', () => {
  test('recordRequested emits a decision.requested event with domain/backend/version context', async () => {
    const { events, executionTraces } = createFakeExecutionTraces();
    const telemetry = new DecisionTelemetryService(executionTraces);

    await telemetry.recordRequested({
      traceId: 'trace-1',
      modelCallId: 'call-1',
      domain: DECISION_DOMAIN_TOOL_ROUTING,
      backend: DecisionBackendKind.FAKE,
      state: baseState,
      space: baseSpace,
    });

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      traceId: 'trace-1',
      type: 'decision.requested',
      modelCallId: 'call-1',
      payload: {
        domain: DECISION_DOMAIN_TOOL_ROUTING,
        backend: DecisionBackendKind.FAKE,
        stateVersion: 'state-v1',
        candidateSetVersion: 'space-v1',
        toolCount: 1,
      },
    });
  });

  test('recordCompleted emits a decision.completed event including fanOutUsed and selections', async () => {
    const { events, executionTraces } = createFakeExecutionTraces();
    const telemetry = new DecisionTelemetryService(executionTraces);

    await telemetry.recordCompleted({
      traceId: 'trace-2',
      modelCallId: 'call-2',
      result: { ...baseResult, confidence: 0.87, fanOutUsed: true },
      space: baseSpace,
      state: baseState,
    });

    expect(events).toHaveLength(1);
    expect(events[0].type).toBe('decision.completed');
    expect(events[0].payload).toMatchObject({
      domain: DECISION_DOMAIN_TOOL_ROUTING,
      backend: DecisionBackendKind.FAKE,
      durationMs: 12,
      confidence: 0.87,
      routingAction: ROUTING_ACTION_INVOKE_TOOL,
      selectedToolName: 'grep',
      fanOutUsed: true,
      stale: false,
      selections: [{ questionId: 'q1', candidateId: 'grep', probability: 0.92 }],
    });
  });

  test('recordCompleted defaults fanOutUsed to false when the backend did not use speculative fan-out', async () => {
    const { events, executionTraces } = createFakeExecutionTraces();
    const telemetry = new DecisionTelemetryService(executionTraces);

    await telemetry.recordCompleted({
      traceId: 'trace-2b',
      result: baseResult,
      space: baseSpace,
      state: baseState,
    });

    expect(events[0].payload.fanOutUsed).toBe(false);
  });

  test('recordError emits a decision.error event and redacts/truncates the message', async () => {
    const { events, executionTraces } = createFakeExecutionTraces();
    const telemetry = new DecisionTelemetryService(executionTraces);
    const longMessage = `backend failed with secret token abc123 ${'x'.repeat(250)}`;

    await telemetry.recordError({ traceId: 'trace-3', modelCallId: 'call-3', code: 'BACKEND_ERROR', message: longMessage });

    expect(events).toHaveLength(1);
    expect(events[0].type).toBe('decision.error');
    expect(events[0].payload.code).toBe('BACKEND_ERROR');
    expect((events[0].payload.message as string).length).toBeLessThanOrEqual(200);
  });

  test('recordStale emits a decision.stale event with reason and version mismatch', async () => {
    const { events, executionTraces } = createFakeExecutionTraces();
    const telemetry = new DecisionTelemetryService(executionTraces);

    await telemetry.recordStale({
      traceId: 'trace-4',
      modelCallId: 'call-4',
      reason: 'state-changed',
      expectedVersion: 'state-v1',
      actualVersion: 'state-v2',
    });

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      type: 'decision.stale',
      payload: { reason: 'state-changed', expectedVersion: 'state-v1', actualVersion: 'state-v2' },
    });
  });

  test('recordFallbackSystem2 emits a decision.fallback.system2 event with the trigger', async () => {
    const { events, executionTraces } = createFakeExecutionTraces();
    const telemetry = new DecisionTelemetryService(executionTraces);

    await telemetry.recordFallbackSystem2({ traceId: 'trace-5', modelCallId: 'call-5', domain: DECISION_DOMAIN_TOOL_ROUTING, trigger: 'confidence' });

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      type: 'decision.fallback.system2',
      payload: { domain: DECISION_DOMAIN_TOOL_ROUTING, trigger: 'confidence' },
    });
  });

  test('recordAuthorityMaterialized emits a decision.authority.materialized event for the domain', async () => {
    const { events, executionTraces } = createFakeExecutionTraces();
    const telemetry = new DecisionTelemetryService(executionTraces);

    await telemetry.recordAuthorityMaterialized({ traceId: 'trace-6', modelCallId: 'call-6', domain: DECISION_DOMAIN_TOOL_ROUTING });

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      type: 'decision.authority.materialized',
      payload: { domain: DECISION_DOMAIN_TOOL_ROUTING },
    });
  });

  test('recordAuthoritySkipped emits a decision.authority.skipped event with the reason', async () => {
    const { events, executionTraces } = createFakeExecutionTraces();
    const telemetry = new DecisionTelemetryService(executionTraces);

    await telemetry.recordAuthoritySkipped({ traceId: 'trace-7', modelCallId: 'call-7', domain: DECISION_DOMAIN_TOOL_ROUTING, reason: 'shadow-mode' });

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      type: 'decision.authority.skipped',
      payload: { domain: DECISION_DOMAIN_TOOL_ROUTING, reason: 'shadow-mode' },
    });
  });

  test('recordShadowDivergence emits a decision.shadow.divergence event comparing shadow vs actual', async () => {
    const { events, executionTraces } = createFakeExecutionTraces();
    const telemetry = new DecisionTelemetryService(executionTraces);
    const shadow: ShadowDecisionRecord = {
      result: { ...baseResult, confidence: 0.5 },
      space: baseSpace,
      state: baseState,
      domain: DECISION_DOMAIN_TOOL_ROUTING,
    };
    const divergence: DecisionDivergence = {
      domain: DECISION_DOMAIN_TOOL_ROUTING,
      shadowRoutingAction: ROUTING_ACTION_INVOKE_TOOL,
      shadowToolName: 'grep',
      actualToolName: 'read_file',
      match: false,
    };

    await telemetry.recordShadowDivergence({ traceId: 'trace-8', modelCallId: 'call-8', shadow, divergence });

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      type: 'decision.shadow.divergence',
      payload: {
        match: false,
        shadowRoutingAction: ROUTING_ACTION_INVOKE_TOOL,
        shadowToolName: 'grep',
        actualToolName: 'read_file',
        confidence: 0.5,
      },
    });
  });

  test('is a no-op without a traceId, even when executionTraces is wired', async () => {
    const { events, executionTraces } = createFakeExecutionTraces();
    const telemetry = new DecisionTelemetryService(executionTraces);

    await telemetry.recordRequested({ domain: DECISION_DOMAIN_TOOL_ROUTING, backend: DecisionBackendKind.FAKE, state: baseState, space: baseSpace });

    expect(events).toHaveLength(0);
  });

  test('is a no-op when executionTraces is not injected (optional dependency)', async () => {
    const telemetry = new DecisionTelemetryService();
    await expect(telemetry.recordCompleted({ traceId: 'trace-9', result: baseResult, space: baseSpace, state: baseState })).resolves.toBeUndefined();
  });
});
