import type { StepExecutionRecord, TaskExecutionMessageLike, TaskLike } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import { sortStepExecutions } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import { t as uiText } from '@/client/lilka/i18n';

export type SendTaskHandoffItem = {
  id: string;
  kind: 'send_task';
  fromAgentName: string;
  toAgentName: string;
  instruction: string;
  fromStepId?: string | null;
  targetStepId?: string | null;
  stepId?: string | null;
  attempt?: number | null;
  createdAt: Date | string;
  executionScope?: {
    agencyId: string | null;
    stepVisitId: string | null;
    invocationPath: NonNullable<StepExecutionRecord['invocationPath']>;
  } | null;
};

type StreamPartLike = {
  type?: unknown;
  toolName?: unknown;
  toolCallId?: unknown;
  input?: unknown;
  output?: unknown;
};

function isSuccessfulToolOutput(output: unknown): boolean {
  if (typeof output === 'string') {
    try {
      return isSuccessfulToolOutput(JSON.parse(output));
    } catch {
      return false;
    }
  }
  return Boolean(output && typeof output === 'object' && (output as { success?: unknown }).success === true);
}

function hasSuccessfulCorrelatedToolResult(parts: StreamPartLike[], call: StreamPartLike, toolName: string): boolean {
  const callIndex = parts.indexOf(call);
  if (callIndex < 0) return false;
  const callId = typeof call.toolCallId === 'string' && call.toolCallId ? call.toolCallId : null;
  for (let index = callIndex + 1; index < parts.length; index += 1) {
    const candidate = parts[index];
    if (candidate.type === 'tool-call' && (!callId || candidate.toolCallId === callId)) break;
    if (candidate.type === 'tool-error' && (callId ? candidate.toolCallId === callId : candidate.toolName === toolName)) return false;
    if (candidate.type !== 'tool-result' || !('output' in candidate)) continue;
    const correlated = callId ? candidate.toolCallId === callId : candidate.toolName === toolName;
    if (!correlated) continue;
    return isSuccessfulToolOutput(candidate.output);
  }
  return false;
}

function resolveAgentName(task: TaskLike | null | undefined, stepId?: string | null): string | null {
  if (!stepId) return null;
  const snapshot = task?.agentVersions?.find((entry) => entry.stepId === stepId);
  return snapshot?.agentName?.trim() || null;
}

export function resolveHandoffTargetName(task: TaskLike | null | undefined, targetStepId?: string | null, targetRecord?: StepExecutionRecord): string {
  return targetRecord?.agentName?.trim() || resolveAgentName(task, targetStepId) || targetRecord?.stepName?.trim() || uiText('task-workflow.next.agent.ead630');
}

function findRecord(records: StepExecutionRecord[], stepId?: string | null, attempt?: number | null): StepExecutionRecord | undefined {
  if (!stepId) return undefined;
  const normalized = stepId.trim().toLocaleLowerCase();
  const matches = (record: StepExecutionRecord) =>
    record.stepId === stepId || (Boolean(record.stepName) && record.stepName?.trim().toLocaleLowerCase() === normalized);
  if (attempt != null) {
    return [...records].reverse().find((record) => matches(record) && (record.attempt ?? 1) === attempt);
  }
  return [...records].reverse().find(matches);
}

function toExecutionScope(record?: StepExecutionRecord): SendTaskHandoffItem['executionScope'] {
  if (!record?.invocationPath?.length) return null;
  return {
    agencyId: record.agencyId ?? null,
    stepVisitId: record.visitId ?? null,
    invocationPath: record.invocationPath,
  };
}

function handoffKey(fromStepId: string | null | undefined, targetStepId: string | null | undefined, instruction: string): string {
  return `${fromStepId ?? ''}:${targetStepId ?? ''}:${instruction}`;
}

function routeAttemptKey(
  fromStepId: string | null | undefined,
  targetStepId: string | null | undefined,
  attempt: number | null | undefined,
  instruction: string,
): string {
  return `${fromStepId ?? ''}:${targetStepId ?? ''}:${attempt ?? 1}:${instruction}`;
}

function handoffTime(value: Date | string): number {
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : Number.POSITIVE_INFINITY;
}

function recordTime(record?: StepExecutionRecord): number {
  const started = record?.startedAt ? new Date(record.startedAt).getTime() : Number.NaN;
  if (Number.isFinite(started)) return started;
  const completed = record?.completedAt ? new Date(record.completedAt).getTime() : Number.NaN;
  return Number.isFinite(completed) ? completed : Number.POSITIVE_INFINITY;
}

function dedupeHandoffs(handoffs: SendTaskHandoffItem[]): SendTaskHandoffItem[] {
  const seenToolCallIds = new Set<string>();
  const seenRoutes = new Set<string>();
  const sorted = [...handoffs].sort((left, right) => handoffTime(left.createdAt) - handoffTime(right.createdAt));
  const unique: SendTaskHandoffItem[] = [];
  for (const handoff of sorted) {
    const toolCallId = handoff.id.startsWith('send_task:') ? handoff.id.slice('send_task:'.length) : handoff.id;
    if (toolCallId && seenToolCallIds.has(toolCallId)) continue;
    const routeKey = routeAttemptKey(handoff.fromStepId, handoff.targetStepId, handoff.attempt, handoff.instruction);
    if (seenRoutes.has(routeKey)) continue;
    if (toolCallId) seenToolCallIds.add(toolCallId);
    seenRoutes.add(routeKey);
    unique.push(handoff);
  }
  return unique;
}

function isRecordTransitionHandoff(previous: StepExecutionRecord, current: StepExecutionRecord): boolean {
  if (current.stepId === previous.stepId) return false;
  // Parallel branches and parent→child continuations never use send_task.
  if (previous.parentStepId || current.parentStepId) return false;
  if (previous.stepId === current.parentStepId) return false;
  if (current.parentStepId && current.parentStepId === previous.parentStepId) return false;
  // Sub-agency and nested invocations always persist explicit send_task in messages.
  if ((previous.invocationPath?.length ?? 0) > 0 || (current.invocationPath?.length ?? 0) > 0) return false;
  // Cross-agency exits are server-driven, not send_task.
  if (previous.agencyId && current.agencyId && previous.agencyId !== current.agencyId) return false;
  const instruction = current.input?.trim() ?? '';
  if (!instruction) return false;
  if (current.parentStepId && instruction === previous.input?.trim()) return false;
  return true;
}

function buildParallelFromLabel(parent: StepExecutionRecord, children: StepExecutionRecord[]): string {
  const childNames = children.map((child) => child.stepName?.trim() || child.stepId).filter(Boolean);
  const parentName = parent.stepName?.trim() || uiText('components.parallel.d4e975');
  if (childNames.length === 0) return parentName;
  return `${parentName} · ${childNames.join(' + ')}`;
}

function extractParallelContinuationHandoffs(records: StepExecutionRecord[], task?: TaskLike | null): SendTaskHandoffItem[] {
  const sorted = sortStepExecutions(records);
  const parentStepIds = new Set(sorted.map((record) => record.parentStepId).filter((parentStepId): parentStepId is string => Boolean(parentStepId)));
  if (parentStepIds.size === 0) return [];

  const handoffs: SendTaskHandoffItem[] = [];
  for (const parentStepId of parentStepIds) {
    const children = sorted.filter((record) => record.parentStepId === parentStepId).sort((left, right) => recordTime(left) - recordTime(right));
    if (children.length === 0) continue;
    if (!children.every((child) => child.status === 'completed')) continue;

    const parent = sorted.find((record) => record.stepId === parentStepId && !record.parentStepId);
    const lastChild = children.at(-1);
    if (!lastChild) continue;

    const lastChildTime = recordTime(lastChild);
    const target = sorted.find(
      (record) =>
        !record.parentStepId &&
        (record.invocationPath?.length ?? 0) === 0 &&
        record.stepId !== parentStepId &&
        !children.some((child) => child.stepId === record.stepId) &&
        recordTime(record) >= lastChildTime,
    );
    if (!target) continue;

    const instruction = target.input?.trim() ?? '';
    if (!instruction) continue;

    const fromStepId = parent?.stepId ?? parentStepId;
    handoffs.push({
      id: `send_task:parallel:${parent?.visitId ?? parentStepId}:${target.visitId ?? target.stepId}`,
      kind: 'send_task',
      fromAgentName: buildParallelFromLabel(
        parent ?? { stepId: parentStepId, stepName: uiText('components.parallel.d4e975'), input: '', status: 'completed' },
        children,
      ),
      toAgentName: resolveHandoffTargetName(task, target.stepId, target),
      instruction,
      fromStepId,
      targetStepId: target.stepId,
      stepId: fromStepId,
      attempt: parent?.attempt ?? children[0]?.attempt ?? null,
      createdAt: target.startedAt ?? target.completedAt ?? new Date().toISOString(),
      executionScope: toExecutionScope(parent),
    });
  }

  return handoffs;
}

function inferSourceRecordForMessage(message: TaskExecutionMessageLike, records: StepExecutionRecord[]): StepExecutionRecord | undefined {
  const msgTime = message.createdAt ? new Date(message.createdAt).getTime() : Number.NaN;
  const stepScoped = message.stepId ? records.filter((record) => record.stepId === message.stepId) : [];

  const matchByTimestamp = (candidates: StepExecutionRecord[]): StepExecutionRecord | undefined => {
    if (candidates.length === 0) return undefined;
    if (candidates.length === 1) return candidates[0];
    if (!Number.isFinite(msgTime)) return candidates.at(-1);

    const ordered = sortStepExecutions(candidates);
    for (let i = 0; i < ordered.length; i += 1) {
      const record = ordered[i];
      if (!record) continue;
      const start = record.startedAt ? new Date(record.startedAt).getTime() : Number.NaN;
      const end = record.completedAt ? new Date(record.completedAt).getTime() : Number.NaN;
      const nextStartedAt = ordered[i + 1]?.startedAt;
      const nextStart = nextStartedAt ? new Date(nextStartedAt).getTime() : Number.NaN;
      if (Number.isFinite(start) && Number.isFinite(end)) {
        if (msgTime >= start - 2_000 && msgTime <= end + 2_000) return record;
      } else if (Number.isFinite(start)) {
        const withinNext = !Number.isFinite(nextStart) || msgTime < nextStart - 500;
        if (msgTime >= start - 2_000 && withinNext) return record;
      }
    }

    // Nearest interval fallback when timestamps drifted slightly outside the exact window
    let best: StepExecutionRecord | undefined;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const record of ordered) {
      const anchor = record.completedAt ? new Date(record.completedAt).getTime() : record.startedAt ? new Date(record.startedAt).getTime() : Number.NaN;
      if (!Number.isFinite(anchor)) continue;
      const dist = Math.abs(msgTime - anchor);
      if (dist < bestDistance) {
        bestDistance = dist;
        best = record;
      }
    }
    return best ?? ordered.at(-1);
  };

  if (stepScoped.length > 0) {
    return matchByTimestamp(stepScoped);
  }
  if (Number.isFinite(msgTime)) {
    const byWindow = records.find((record) => {
      const start = record.startedAt ? new Date(record.startedAt).getTime() : Number.NaN;
      const end = record.completedAt ? new Date(record.completedAt).getTime() : Number.NaN;
      if (Number.isFinite(start) && Number.isFinite(end)) {
        return msgTime >= start - 2_000 && msgTime <= end + 2_000;
      }
      return false;
    });
    if (byWindow) return byWindow;
  }
  const authorName = (message as TaskExecutionMessageLike & { authorName?: string | null }).authorName?.trim();
  if (authorName) {
    const authorScoped = records.filter((record) => record.agentName?.trim() === authorName);
    if (authorScoped.length > 0) return matchByTimestamp(authorScoped);
  }
  return undefined;
}

function extractSendTaskPayloadFromToolPart(part: StreamPartLike): Record<string, unknown> | null {
  if (part.type !== 'tool-call' || !part.input || typeof part.input !== 'object') return null;
  if (part.toolName === 'send_task') return part.input as Record<string, unknown>;
  if (part.toolName === 'execute_tools') {
    const input = part.input as Record<string, unknown>;
    if (input.name === 'send_task') {
      const args = input.args ?? input.arguments;
      if (args && typeof args === 'object' && !Array.isArray(args)) return args as Record<string, unknown>;
    }
  }
  return null;
}

function extractSendTaskHandoffsFromMessages(
  messages: TaskExecutionMessageLike[],
  records: StepExecutionRecord[],
  task?: TaskLike | null,
): SendTaskHandoffItem[] {
  const handoffs: SendTaskHandoffItem[] = [];
  const seenToolCallIds = new Set<string>();
  for (const message of messages) {
    const parts = (message.streamParts ?? []).filter((part): part is StreamPartLike => Boolean(part && typeof part === 'object'));
    for (let index = 0; index < parts.length; index += 1) {
      const part = parts[index];
      const input = extractSendTaskPayloadFromToolPart(part);
      if (!input || typeof part.toolName !== 'string') continue;
      if (!hasSuccessfulCorrelatedToolResult(parts, part, part.toolName)) continue;
      const toolCallId = typeof part.toolCallId === 'string' && part.toolCallId ? part.toolCallId : `${message.id ?? 'message'}-${index}`;
      if (seenToolCallIds.has(toolCallId)) continue;
      seenToolCallIds.add(toolCallId);
      const instruction = typeof input.instruction === 'string' ? input.instruction.trim() : '';
      const rawTargetStepId = typeof input.targetStepId === 'string' ? input.targetStepId : null;
      if (!instruction) continue;
      const sourceRecord = inferSourceRecordForMessage(message, records);
      const sourceStepId = message.stepId ?? sourceRecord?.stepId ?? null;
      const targetRecord = findRecord(records, rawTargetStepId);
      const targetStepId = targetRecord?.stepId ?? rawTargetStepId;
      const authorFallback = (message as TaskExecutionMessageLike & { authorName?: string | null }).authorName?.trim() || null;
      handoffs.push({
        id: `send_task:${toolCallId}`,
        kind: 'send_task',
        fromAgentName: sourceRecord?.agentName?.trim() || authorFallback || resolveAgentName(task, sourceStepId) || uiText('components.agent.354b2d'),
        toAgentName: resolveHandoffTargetName(task, targetStepId, targetRecord),
        instruction,
        fromStepId: sourceStepId,
        targetStepId,
        stepId: sourceStepId,
        attempt: sourceRecord?.attempt ?? null,
        createdAt: message.createdAt ?? sourceRecord?.completedAt ?? sourceRecord?.startedAt ?? new Date().toISOString(),
        executionScope: toExecutionScope(sourceRecord),
      });
    }
  }
  return handoffs;
}

function extractSendTaskHandoffsFromRecords(records: StepExecutionRecord[], task?: TaskLike | null): SendTaskHandoffItem[] {
  const sorted = sortStepExecutions(records);
  const handoffs: SendTaskHandoffItem[] = [];
  const seen = new Set<string>();
  for (let index = 1; index < sorted.length; index += 1) {
    const current = sorted[index];
    const previous = sorted[index - 1];
    if (!isRecordTransitionHandoff(previous, current)) continue;
    const instruction = current.input?.trim() ?? '';
    const key = handoffKey(previous.stepId, current.stepId, instruction);
    if (seen.has(key)) continue;
    seen.add(key);
    handoffs.push({
      id: `send_task:record:${previous.visitId ?? previous.stepId}:${current.visitId ?? current.stepId}:${index}`,
      kind: 'send_task',
      fromAgentName: previous.agentName?.trim() || resolveAgentName(task, previous.stepId) || uiText('components.agent.354b2d'),
      toAgentName: resolveHandoffTargetName(task, current.stepId, current),
      instruction,
      fromStepId: previous.stepId,
      targetStepId: current.stepId,
      stepId: previous.stepId,
      attempt: previous.attempt ?? null,
      createdAt: current.startedAt ?? current.completedAt ?? previous.completedAt ?? new Date().toISOString(),
      executionScope: toExecutionScope(previous),
    });
  }
  return handoffs;
}

export function extractSendTaskHandoffs(messages: TaskExecutionMessageLike[], records: StepExecutionRecord[], task?: TaskLike | null): SendTaskHandoffItem[] {
  const fromMessages = extractSendTaskHandoffsFromMessages(messages, records, task);
  const messageRoutes = new Set(fromMessages.map((item) => routeAttemptKey(item.fromStepId, item.targetStepId, item.attempt, item.instruction)));
  const fromRecords = extractSendTaskHandoffsFromRecords(records, task).filter(
    (item) => !messageRoutes.has(routeAttemptKey(item.fromStepId, item.targetStepId, item.attempt, item.instruction)),
  );
  const fromParallel = extractParallelContinuationHandoffs(records, task).filter(
    (item) => !messageRoutes.has(routeAttemptKey(item.fromStepId, item.targetStepId, item.attempt, item.instruction)),
  );
  return dedupeHandoffs([...fromMessages, ...fromRecords, ...fromParallel]);
}
