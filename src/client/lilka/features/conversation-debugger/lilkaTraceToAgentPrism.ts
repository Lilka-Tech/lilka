import type { TokenUsage, TraceSpan, TraceSpanAttribute, TraceSpanStatus } from '@evilmartians/agent-prism-types';
import type { StepExecutionRecord, TaskExecutionMessageLike } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import { collectPresentationSecrets, redactPresentationText, redactPresentationValue } from '@/shared/helpers/presentation-redaction.helper';

export interface LilkaTraceEventLike {
  id: string;
  sequence: number;
  type: string;
  sourceReference?: string | null;
  stepId?: string | null;
  modelCallId?: string | null;
  toolCallId?: string | null;
  payload?: Record<string, unknown> | null;
  occurredAt: string | Date;
}

export interface LilkaContextSnapshotLike {
  id: string;
  stepId?: string | null;
  modelCallId?: string | null;
  requestPreparedEventId?: string | null;
  transportCaptureLevel?: 'logical_only' | 'normalized_request' | 'exact_transport';
  context: Record<string, unknown>;
  createdAt: string | Date;
}

export interface LilkaResponsePartBatchLike {
  id: string;
  modelCallId: string;
  messageId?: string | null;
  partIndexStart: number;
  partIndexEnd: number;
  bodyState: 'available' | 'purged' | 'unavailable';
  parts: Array<{
    partIndex: number;
    type: string;
    occurredAt: string | Date;
    payload: Record<string, unknown>;
    toolCallId?: string | null;
  }> | null;
}

function toDate(value?: string | Date | null, fallback = new Date()): Date {
  if (!value) return fallback;
  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isNaN(parsed.getTime()) ? fallback : parsed;
}

function safeJson(value: unknown, secrets: readonly string[]): string {
  try {
    const redacted = redactPresentationValue(value, secrets);
    return JSON.stringify(redacted, null, 2);
  } catch {
    return redactPresentationText(String(value), secrets);
  }
}

function stringAttr(key: string, value: string | undefined | null): TraceSpanAttribute | null {
  if (!value) return null;
  return { key, value: { stringValue: value } };
}

function parseUsageFromPayload(payload?: Record<string, unknown> | null): TokenUsage | undefined {
  if (!payload) return undefined;
  const raw = (payload.usage ?? payload) as Record<string, unknown>;
  const input = typeof raw.inputTokens === 'number' ? raw.inputTokens : undefined;
  const output = typeof raw.outputTokens === 'number' ? raw.outputTokens : undefined;
  const cacheRead = typeof raw.cachedInputTokens === 'number' ? raw.cachedInputTokens : undefined;
  const total = typeof raw.totalTokens === 'number' ? raw.totalTokens : undefined;
  const cost = typeof raw.costUsd === 'number' ? raw.costUsd : undefined;
  if (input === undefined && output === undefined && total === undefined) return undefined;
  const usage: TokenUsage = {};
  if (input !== undefined) usage.input = { tokens: input };
  if (output !== undefined) usage.output = { tokens: output, ...(cost !== undefined ? { cost } : {}) };
  if (cacheRead !== undefined) usage.cache_read = { tokens: cacheRead };
  if (input === undefined && output === undefined && total !== undefined) {
    usage.total = { tokens: total, ...(cost !== undefined ? { cost } : {}) };
  }
  return usage;
}

function mapStepStatusToSpanStatus(status: StepExecutionRecord['status']): TraceSpanStatus {
  if (status === 'failed') return 'error';
  if (status === 'running') return 'pending';
  return 'success';
}

export function lilkaTraceToAgentPrismSpans({
  events,
  snapshots = [],
  responsePartBatches = [],
  records = [],
  messages = [],
}: {
  events: LilkaTraceEventLike[];
  snapshots?: LilkaContextSnapshotLike[];
  responsePartBatches?: LilkaResponsePartBatchLike[];
  records?: StepExecutionRecord[];
  messages?: TaskExecutionMessageLike[];
}): TraceSpan[] {
  const secrets = [...new Set([...collectPresentationSecrets(messages), ...collectPresentationSecrets(events)])];
  const sortedEvents = [...events].sort((left, right) => left.sequence - right.sequence);

  const snapshotByModelCallId = new Map<string, LilkaContextSnapshotLike>();
  const snapshotByEventId = new Map<string, LilkaContextSnapshotLike>();
  for (const snapshot of snapshots) {
    if (snapshot.modelCallId) snapshotByModelCallId.set(snapshot.modelCallId, snapshot);
    if (snapshot.requestPreparedEventId) snapshotByEventId.set(snapshot.requestPreparedEventId, snapshot);
  }

  const batchesByModelCallId = new Map<string, LilkaResponsePartBatchLike[]>();
  for (const batch of responsePartBatches) {
    const list = batchesByModelCallId.get(batch.modelCallId) ?? [];
    list.push(batch);
    batchesByModelCallId.set(batch.modelCallId, list);
  }

  // Group events by modelCallId, toolCallId, or standalone
  const modelCalls = new Map<
    string,
    {
      id: string;
      stepId: string | null;
      startTime: Date;
      endTime: Date;
      status: TraceSpanStatus;
      modelName: string | null;
      input: string | undefined;
      outputParts: string[];
      reasoningParts: string[];
      usage: TokenUsage | undefined;
      attributes: TraceSpanAttribute[];
      raw: string[];
      tools: Map<string, TraceSpan>;
    }
  >();

  const orphanTools = new Map<string, TraceSpan>();
  const standaloneEvents: Array<{ stepId: string | null; span: TraceSpan }> = [];

  const ensureModelCall = (modelCallId: string, event: LilkaTraceEventLike) => {
    let existing = modelCalls.get(modelCallId);
    if (!existing) {
      const snap = snapshotByModelCallId.get(modelCallId) ?? snapshotByEventId.get(event.id);
      const modelName =
        typeof event.payload?.model === 'string'
          ? event.payload.model
          : typeof event.payload?.modelId === 'string'
            ? event.payload.modelId
            : typeof snap?.context?.model === 'string'
              ? snap.context.model
              : null;
      const attrs = [
        stringAttr('gen_ai.request.model', modelName),
        stringAttr('lilka.model_call_id', modelCallId),
        stringAttr('lilka.transport_capture', snap?.transportCaptureLevel),
        stringAttr('lilka.step_id', event.stepId),
      ].filter((a): a is TraceSpanAttribute => a !== null);

      existing = {
        id: `llm:${modelCallId}`,
        stepId: event.stepId ?? snap?.stepId ?? null,
        startTime: toDate(event.occurredAt),
        endTime: toDate(event.occurredAt),
        status: 'success',
        modelName,
        input: snap ? safeJson(snap.context, secrets) : undefined,
        outputParts: [],
        reasoningParts: [],
        usage: undefined,
        attributes: attrs,
        raw: [],
        tools: new Map(),
      };
      modelCalls.set(modelCallId, existing);
    }
    return existing;
  };

  for (const event of sortedEvents) {
    const time = toDate(event.occurredAt);
    const type = event.type;
    const payload = event.payload ?? {};

    if (type.startsWith('model.') || (event.modelCallId && (type.startsWith('response.') || type.startsWith('reasoning.')))) {
      const callId = event.modelCallId ?? `event-${event.id}`;
      const call = ensureModelCall(callId, event);
      if (time < call.startTime) call.startTime = time;
      if (time > call.endTime) call.endTime = time;
      call.raw.push(safeJson(event, secrets));

      const snap = snapshotByEventId.get(event.id);
      if (snap && !call.input) {
        call.input = safeJson(snap.context, secrets);
      }
      if (type.includes('error') || type.includes('fail')) {
        call.status = 'error';
      }
      const usage = parseUsageFromPayload(payload);
      if (usage) call.usage = usage;

      if (typeof payload.text === 'string' && payload.text) {
        if (type.includes('reasoning')) call.reasoningParts.push(redactPresentationText(payload.text, secrets));
        else call.outputParts.push(redactPresentationText(payload.text, secrets));
      }
      continue;
    }

    if (type.startsWith('tool.') || event.toolCallId) {
      const toolId = event.toolCallId ?? `tool-${event.id}`;
      const toolName = redactPresentationText(
        typeof payload.toolName === 'string' ? payload.toolName : typeof payload.name === 'string' ? payload.name : toolId,
        secrets,
      );
      const targetMap = event.modelCallId ? ensureModelCall(event.modelCallId, event).tools : orphanTools;
      const existing = targetMap.get(toolId);
      const isError = type.includes('error') || type.includes('fail') || type.includes('denied');

      if (existing) {
        if (time > existing.endTime) existing.endTime = time;
        if (isError) existing.status = 'error';
        if (payload.output !== undefined || payload.result !== undefined || payload.error !== undefined) {
          existing.output = safeJson(payload.output ?? payload.result ?? { error: payload.error }, secrets);
        }
        if (!existing.input && (payload.input !== undefined || payload.args !== undefined)) {
          existing.input = safeJson(payload.input ?? payload.args, secrets);
        }
        existing.raw.push(safeJson(event, secrets));
      } else {
        targetMap.set(toolId, {
          id: `tool:${toolId}:${event.sequence}`,
          title: toolName,
          type: 'tool_execution',
          status: isError ? 'error' : type.includes('start') || type.includes('call') ? 'pending' : 'success',
          startTime: time,
          endTime: time,
          input: payload.input !== undefined || payload.args !== undefined ? safeJson(payload.input ?? payload.args, secrets) : undefined,
          output:
            payload.output !== undefined || payload.result !== undefined || payload.error !== undefined
              ? safeJson(payload.output ?? payload.result ?? { error: payload.error }, secrets)
              : undefined,
          attributes: [stringAttr('gen_ai.tool.name', toolName), stringAttr('lilka.tool_call_id', toolId), stringAttr('lilka.event_type', type)].filter(
            (a): a is TraceSpanAttribute => a !== null,
          ),
          raw: [safeJson(event, secrets)],
        });
      }
      continue;
    }

    // Filter out noisy bookkeeping events unless they are errors/cognitive/compaction/hooks
    if (type === 'message.persisted' || type === 'message.accepted') continue;

    const isError = type.includes('error') || type.includes('fail');
    const spanType = type === 'cognitive.operation' || type.includes('hook') ? 'guardrail' : 'event';
    standaloneEvents.push({
      stepId: event.stepId ?? null,
      span: {
        id: `evt:${event.id}`,
        title: redactPresentationText(typeof payload.summary === 'string' ? `${type} · ${payload.summary}` : type, secrets),
        type: spanType,
        status: isError ? 'error' : 'success',
        startTime: time,
        endTime: time,
        input: safeJson(payload, secrets),
        attributes: [stringAttr('lilka.event_type', type), stringAttr('lilka.step_id', event.stepId)].filter((a): a is TraceSpanAttribute => a !== null),
        raw: [safeJson(event, secrets)],
      },
    });
  }

  // Hydrate model calls with ResponsePartBatches (reasoning + text + tool calls)
  for (const [modelCallId, batches] of batchesByModelCallId.entries()) {
    const call = modelCalls.get(modelCallId);
    if (!call) continue;
    for (const batch of batches) {
      for (const part of batch.parts ?? []) {
        const partTime = toDate(part.occurredAt, call.endTime);
        if (partTime > call.endTime) call.endTime = partTime;
        const p = part.payload ?? {};
        if ((part.type === 'reasoning' || part.type === 'reasoning-delta') && typeof p.text === 'string') {
          call.reasoningParts.push(redactPresentationText(p.text, secrets));
        } else if ((part.type === 'text' || part.type === 'text-delta') && typeof p.text === 'string') {
          call.outputParts.push(redactPresentationText(p.text, secrets));
        }
      }
    }
  }

  // Finalize model call TraceSpans
  const llmSpansByStep = new Map<string, TraceSpan[]>();
  const rootLlmSpans: TraceSpan[] = [];

  for (const call of modelCalls.values()) {
    const children = [...call.tools.values()].sort((a, b) => a.startTime.getTime() - b.startTime.getTime());
    for (const child of children) {
      if (child.status === 'pending' && call.status !== 'pending') child.status = 'success';
    }
    const reasoningText = call.reasoningParts.join('');
    const outputText = call.outputParts.join('');
    const span: TraceSpan = {
      id: call.id,
      title: call.modelName ? `Model · ${call.modelName}` : 'Model Call',
      type: 'llm_call',
      status: call.status,
      startTime: call.startTime,
      endTime: call.endTime,
      input: call.input,
      output: outputText || undefined,
      reasoning: reasoningText ? { content: reasoningText } : undefined,
      tokenUsage: call.usage,
      attributes: call.attributes,
      children: children.length > 0 ? children : undefined,
      raw: call.raw,
    };
    if (call.stepId) {
      const list = llmSpansByStep.get(call.stepId) ?? [];
      list.push(span);
      llmSpansByStep.set(call.stepId, list);
    } else {
      rootLlmSpans.push(span);
    }
  }

  // If we have Line/Station records, wrap spans under hierarchical Station spans
  if (records.length > 0) {
    const stationSpans: TraceSpan[] = records.map((record, idx) => {
      const startTime = toDate(record.startedAt ?? record.completedAt);
      const endTime = toDate(record.completedAt ?? record.startedAt, startTime);
      const stepChildren: TraceSpan[] = [
        ...(llmSpansByStep.get(record.stepId) ?? []),
        ...standaloneEvents.filter((entry) => entry.stepId === record.stepId).map((entry) => entry.span),
      ].sort((a, b) => a.startTime.getTime() - b.startTime.getTime());

      const label = record.agentName ? `${record.stepName} (${record.agentName})` : record.stepName;
      return {
        id: `station:${record.visitId ?? record.stepId}:${record.attempt ?? idx}`,
        title: (record.attempt ?? 1) > 1 ? `${label} · Retorno #${record.attempt}` : label,
        type: record.invocationPath?.length ? 'chain_operation' : 'agent_invocation',
        status: mapStepStatusToSpanStatus(record.status),
        startTime,
        endTime,
        input: record.input ? redactPresentationText(record.input, secrets) : undefined,
        output: record.output ? redactPresentationText(record.output, secrets) : undefined,
        attributes: [stringAttr('lilka.station_id', record.stepId), stringAttr('gen_ai.agent.name', record.agentName)].filter(
          (a): a is TraceSpanAttribute => a !== null,
        ),
        children: stepChildren.length > 0 ? stepChildren : undefined,
        raw: [safeJson(record, secrets)],
      };
    });

    return [...stationSpans, ...rootLlmSpans, ...orphanTools.values(), ...standaloneEvents.filter((entry) => !entry.stepId).map((entry) => entry.span)].sort(
      (a, b) => a.startTime.getTime() - b.startTime.getTime(),
    );
  }

  // Plain conversation trace (no stations)
  const ungroupedStepSpans = [...llmSpansByStep.values()].flat();
  return [...rootLlmSpans, ...ungroupedStepSpans, ...orphanTools.values(), ...standaloneEvents.map((entry) => entry.span)].sort(
    (a, b) => a.startTime.getTime() - b.startTime.getTime(),
  );
}
