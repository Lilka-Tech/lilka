import { type CSSProperties, type ReactNode, useMemo } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { AgentMsgPartsList } from '@/client/lilka/components/molecules/AgentMsg';
import type { AgentMsgPart } from '@/client/lilka/components/molecules/AgentMsg/AgentMsg.helpers';
import { resolveAgentMsgParts } from '@/client/lilka/features/chat/components/MessagesList/MessagesList';
import type { StepExecutionRecord, TaskExecutionMessageLike, TaskLike } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import { sortStepExecutions } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import { trpc } from '@/client/lilka/service';
import type { ConversationResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';

type TraceEvent = {
  id: string;
  sequence: number;
  type: string;
  sourceReference?: string | null;
  stepId?: string | null;
  modelCallId?: string | null;
  toolCallId?: string | null;
  payload?: Record<string, unknown> | null;
  occurredAt: string | Date;
};
type ContextSnapshot = {
  id: string;
  stepId?: string | null;
  modelCallId?: string | null;
  requestPreparedEventId?: string | null;
  transportCaptureLevel?: 'logical_only' | 'normalized_request' | 'exact_transport';
  context: Record<string, unknown>;
  createdAt: string | Date;
};
type ResponsePartBatch = {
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
};
type ItemKind = 'step' | 'tool' | 'message' | 'model' | 'system' | 'error';
type TimelineItem = {
  id: string;
  occurredAt: Date;
  order: number;
  stepId: string | null;
  attemptHint?: number;
  kind: ItemKind;
  title: string;
  subtitle?: string;
  preview?: string;
  content?: ReactNode;
  defaultOpen?: boolean;
};

export type ActivityGroup = {
  key: string;
  title: string;
  subtitle: string;
  items: TimelineItem[];
  children: ActivityGroup[];
  sortIndex: number;
};

export type SubagencyActivityGroup = {
  key: string;
  agencyName: string;
  wrapperStepName: string;
  wrapperAttempt: number;
  groups: ActivityGroup[];
  children: SubagencyActivityGroup[];
};

export type ActivityTimelineEntry =
  | { kind: 'group'; sortAt: number; sortIndex: number; group: ActivityGroup }
  | { kind: 'subagency'; sortAt: number; sortIndex: number; group: SubagencyActivityGroup };

function recordGroupKey(record: StepExecutionRecord, recordIndex: number): string {
  return `${record.stepId}:attempt:${record.attempt ?? recordIndex}`;
}

export function isAgentStep(record: StepExecutionRecord): boolean {
  return Boolean(record.agentId || record.agentName);
}

export function resolveActivityGroupRecord(group: ActivityGroup, records: StepExecutionRecord[]): StepExecutionRecord | undefined {
  const sorted = sortStepExecutions(records);
  return sorted.find((record, index) => recordGroupKey(record, index) === group.key);
}

export function activityGroupSortTime(group: ActivityGroup): number {
  const itemTimes = group.items.map((item) => item.occurredAt.getTime());
  const childTimes = group.children.map(activityGroupSortTime);
  return Math.min(...itemTimes, ...childTimes, Number.POSITIVE_INFINITY);
}

export function subagencyActivityGroupSortTime(group: SubagencyActivityGroup): number {
  const groupTimes = group.groups.map(activityGroupSortTime);
  const childTimes = group.children.map(subagencyActivityGroupSortTime);
  return Math.min(...groupTimes, ...childTimes, Number.POSITIVE_INFINITY);
}

export function subagencyActivityGroupSortIndex(group: SubagencyActivityGroup): number {
  const groupIndexes = group.groups.map((entry) => entry.sortIndex);
  const childIndexes = group.children.map(subagencyActivityGroupSortIndex);
  return Math.min(...groupIndexes, ...childIndexes, Number.POSITIVE_INFINITY);
}


export function nestSubagencyActivityGroups(
  groups: ActivityGroup[],
  records: StepExecutionRecord[],
): { root: ActivityGroup[]; subagencyGroups: SubagencyActivityGroup[] } {
  const root: ActivityGroup[] = [];
  const subagencyGroups: SubagencyActivityGroup[] = [];
  const insert = (
    siblings: SubagencyActivityGroup[],
    path: NonNullable<StepExecutionRecord['invocationPath']>,
    group: ActivityGroup,
    depth: number,
  ): boolean => {
    const scope = path[depth];
    if (!scope) return false;
    let wrapper = siblings.find((candidate) => candidate.key === scope.wrapperVisitId);
    if (!wrapper) {
      wrapper = {
        key: scope.wrapperVisitId,
        agencyName: scope.agencyName,
        wrapperStepName: scope.wrapperStepName,
        wrapperAttempt: scope.wrapperAttempt,
        groups: [],
        children: [],
      };
      siblings.push(wrapper);
    }
    if (depth === path.length - 1) {
      wrapper.groups.push(group);
      return true;
    }
    return insert(wrapper.children, path, group, depth + 1);
  };

  for (const group of groups) {
    const record = resolveActivityGroupRecord(group, records);
    const path = record?.invocationPath ?? [];
    if (path.length === 0) root.push(group);
    else if (!insert(subagencyGroups, path, group, 0)) root.push(group);
  }

  return { root, subagencyGroups };
}

export function buildInterleavedActivityTimeline(groups: ActivityGroup[], records: StepExecutionRecord[]): ActivityTimelineEntry[] {
  const nested = nestSubagencyActivityGroups(groups, records);
  const entries: ActivityTimelineEntry[] = [
    ...nested.root.map((group) => ({
      kind: 'group' as const,
      sortAt: activityGroupSortTime(group),
      sortIndex: Number.isFinite(group.sortIndex) ? group.sortIndex : Number.POSITIVE_INFINITY,
      group,
    })),
    ...nested.subagencyGroups.map((group) => ({
      kind: 'subagency' as const,
      sortAt: subagencyActivityGroupSortTime(group),
      sortIndex: subagencyActivityGroupSortIndex(group),
      group,
    })),
  ];
  return entries.sort((left, right) => left.sortAt - right.sortAt || left.sortIndex - right.sortIndex);
}

function sortActivityGroups(entries: ActivityGroup[]): ActivityGroup[] {
  return entries.sort((left, right) => {
    const leftTime = activityGroupSortTime(left);
    const rightTime = activityGroupSortTime(right);
    if (leftTime !== rightTime) return leftTime - rightTime;
    return left.sortIndex - right.sortIndex || left.title.localeCompare(right.title, 'pt-BR');
  });
}

function buildSubagencyActivityChildren(group: SubagencyActivityGroup): Array<
  | { kind: 'group'; sortAt: number; sortIndex: number; group: ActivityGroup }
  | { kind: 'subagency'; sortAt: number; sortIndex: number; group: SubagencyActivityGroup }
> {
  const entries = [
    ...group.groups.map((entry) => ({
      kind: 'group' as const,
      sortAt: activityGroupSortTime(entry),
      sortIndex: Number.isFinite(entry.sortIndex) ? entry.sortIndex : Number.POSITIVE_INFINITY,
      group: entry,
    })),
    ...group.children.map((entry) => ({
      kind: 'subagency' as const,
      sortAt: subagencyActivityGroupSortTime(entry),
      sortIndex: subagencyActivityGroupSortIndex(entry),
      group: entry,
    })),
  ];
  return entries.sort((left, right) => left.sortAt - right.sortAt || left.sortIndex - right.sortIndex);
}

export function buildActivityGroups(
  items: TimelineItem[],
  records: StepExecutionRecord[],
  scopeTitle: string,
  scopeSubtitle: string,
): ActivityGroup[] {
  const sortedRecords = sortStepExecutions(records);
  const agentRecords = sortedRecords.filter(isAgentStep);
  const sortedRecordIndex = new Map<StepExecutionRecord, number>();
  sortedRecords.forEach((record, index) => sortedRecordIndex.set(record, index));
  const sortIndexByKey = new Map<string, number>();
  sortedRecords.forEach((record, index) => {
    const key = recordGroupKey(record, index);
    if (!sortIndexByKey.has(key)) sortIndexByKey.set(key, index);
  });

  const groups = new Map<string, ActivityGroup>();
  const ensureGroup = (key: string, record?: StepExecutionRecord): ActivityGroup => {
    const existing = groups.get(key);
    if (existing) return existing;
    const group: ActivityGroup = {
      key,
      title: record?.stepName ?? (key === 'task' ? scopeTitle : `Step ${key.slice(0, 8)}`),
      subtitle: record?.agentName ? `Agente ${record.agentName}${record.attempt ? ` · tentativa ${record.attempt}` : ''}` : scopeSubtitle,
      items: [],
      children: [],
      sortIndex: sortIndexByKey.get(key) ?? Number.POSITIVE_INFINITY,
    };
    groups.set(key, group);
    return group;
  };

  const resolveRecordIndex = (record: StepExecutionRecord): number => sortedRecordIndex.get(record) ?? sortedRecords.indexOf(record);

  const resolveGroupRecord = (item: TimelineItem): StepExecutionRecord | undefined =>
    resolveTimelineRecord(item, agentRecords) ?? resolveTimelineRecord(item, sortedRecords);

  for (const item of items) {
    const record = resolveGroupRecord(item);
    const recordIndex = record ? resolveRecordIndex(record) : -1;
    const key = record ? recordGroupKey(record, recordIndex) : (item.stepId ? `${item.stepId}:attempt:${item.attemptHint ?? 1}` : 'task');
    ensureGroup(key, record).items.push(item);
  }

  for (const record of sortedRecords) {
    if (!record.parentStepId) continue;
    const childIndex = resolveRecordIndex(record);
    const childKey = recordGroupKey(record, childIndex);
    const parentRecord = sortedRecords.find(
      (candidate) => candidate.stepId === record.parentStepId && (candidate.attempt ?? 1) === (record.attempt ?? 1),
    );
    const parentKey = parentRecord ? recordGroupKey(parentRecord, resolveRecordIndex(parentRecord)) : `${record.parentStepId}:attempt:${record.attempt ?? 1}`;
    ensureGroup(parentKey, parentRecord);
    ensureGroup(childKey, record);
  }

  const childKeys = new Set<string>();
  for (const record of sortedRecords) {
    if (!record.parentStepId) continue;
    const childIndex = resolveRecordIndex(record);
    const childKey = recordGroupKey(record, childIndex);
    const parentRecord = sortedRecords.find(
      (candidate) => candidate.stepId === record.parentStepId && (candidate.attempt ?? 1) === (record.attempt ?? 1),
    );
    const parentKey = parentRecord ? recordGroupKey(parentRecord, resolveRecordIndex(parentRecord)) : `${record.parentStepId}:attempt:${record.attempt ?? 1}`;
    const parentGroup = groups.get(parentKey);
    const childGroup = groups.get(childKey);
    if (!parentGroup || !childGroup || childKeys.has(childKey)) continue;
    parentGroup.children.push(childGroup);
    childKeys.add(childKey);
  }

  const sortGroups = (entries: ActivityGroup[]) => sortActivityGroups(entries);
  for (const group of groups.values()) sortGroups(group.children);
  return sortGroups(
    [...groups.values()].filter((group) => {
      if (childKeys.has(group.key) || group.key === 'task') return false;
      const record = resolveActivityGroupRecord(group, sortedRecords);
      if (!record) return group.children.length > 0;
      if (isAgentStep(record)) return true;
      return group.children.length > 0;
    }),
  );
}

const kindTone: Record<ItemKind, string> = {
  step: 'var(--lk-info)',
  tool: 'var(--lk-accent)',
  message: 'var(--lk-ok)',
  model: 'var(--lk-run)',
  system: 'var(--lk-fg-3)',
  error: 'var(--lk-err)',
};

function messageParts(message: TaskExecutionMessageLike): AgentMsgPart[] {
  return (
    resolveAgentMsgParts({
      streamParts: message.streamParts ?? undefined,
      parts: undefined,
      content: message.content,
      role: message.role ?? 'assistant',
      id: message.id ?? 'task-message',
      createdAt: new Date(message.createdAt ?? Date.now()),
    } as ConversationResponse['messages'][number]) ?? []
  );
}

export function mergeNarrativeParts(parts: AgentMsgPart[]): AgentMsgPart[] {
  const merged: AgentMsgPart[] = [];
  for (const part of parts) {
    if (part.type === 'tool-call' || part.type === 'activity' || part.type === 'acp-user-prompt') continue;
    const previous = merged.at(-1);
    if (previous && previous.type === part.type && (part.type === 'text' || part.type === 'reasoning')) {
      previous.text = `${previous.text.trimEnd()}\n\n${part.text.trimStart()}`;
    } else merged.push({ ...part });
  }
  return merged;
}

function toolEventTimes(events: TraceEvent[]): { startedAt: Map<string, number>; completedAt: Map<string, number> } {
  const startedAt = new Map<string, number>();
  const completedAt = new Map<string, number>();
  for (const event of events) {
    const key = toolEventCorrelationKey(event);
    if (!key) continue;
    const time = new Date(event.occurredAt).getTime();
    if (event.type === 'tool.call.started' || event.type === 'tool.call') {
      if (!startedAt.has(key)) startedAt.set(key, time);
      continue;
    }
    if (event.type === 'tool.call.failed') {
      completedAt.set(key, time);
      if (!startedAt.has(key)) startedAt.set(key, time);
      continue;
    }
    if (event.type === 'tool.result' || event.type === 'tool.call.completed') {
      completedAt.set(key, time);
      if (!startedAt.has(key)) startedAt.set(key, time);
    }
  }
  return { startedAt, completedAt };
}

type JournalToolScheduleEntry = {
  key: string;
  toolName: string;
  stepId: string | null;
  startedAt: number;
  completedAt: number | null;
};

function buildJournalToolSchedule(events: TraceEvent[]): JournalToolScheduleEntry[] {
  const { startedAt, completedAt } = toolEventTimes(events);
  const entries: JournalToolScheduleEntry[] = [];
  const seen = new Set<string>();
  for (const event of events) {
    if (event.type !== 'tool.call.started' && event.type !== 'tool.call') continue;
    const key = toolEventCorrelationKey(event);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const payload = event.payload ?? {};
    const toolName = typeof payload.toolName === 'string' && payload.toolName ? payload.toolName : 'Ferramenta';
    entries.push({
      key,
      toolName,
      stepId: event.stepId ?? (typeof payload.stepId === 'string' ? payload.stepId : null),
      startedAt: startedAt.get(key) ?? new Date(event.occurredAt).getTime(),
      completedAt: completedAt.get(key) ?? null,
    });
  }
  return entries.sort((left, right) => left.startedAt - right.startedAt || left.key.localeCompare(right.key));
}

function matchesJournalToolStep(entry: JournalToolScheduleEntry, stepId: string | null): boolean {
  return !stepId || !entry.stepId || entry.stepId === stepId;
}

export function resolveStreamToolJournalTiming(
  toolCallId: string | undefined,
  toolName: string,
  stepId: string | null,
  schedule: JournalToolScheduleEntry[],
  startedAt: Map<string, number>,
  completedAt: Map<string, number>,
  usedKeys: Set<string>,
): { journalKey: string | null; started: number | undefined; completed: number | undefined } {
  if (toolCallId && startedAt.has(toolCallId) && !usedKeys.has(toolCallId)) {
    usedKeys.add(toolCallId);
    return { journalKey: toolCallId, started: startedAt.get(toolCallId), completed: completedAt.get(toolCallId) };
  }

  const byName = schedule.find((entry) => !usedKeys.has(entry.key) && matchesJournalToolStep(entry, stepId) && entry.toolName === toolName);
  if (byName) {
    usedKeys.add(byName.key);
    return { journalKey: byName.key, started: byName.startedAt, completed: byName.completedAt ?? undefined };
  }

  const ordinal = schedule.find((entry) => !usedKeys.has(entry.key) && matchesJournalToolStep(entry, stepId));
  if (ordinal) {
    usedKeys.add(ordinal.key);
    return { journalKey: ordinal.key, started: ordinal.startedAt, completed: ordinal.completedAt ?? undefined };
  }

  if (toolCallId) return { journalKey: toolCallId, started: undefined, completed: undefined };
  return { journalKey: null, started: undefined, completed: undefined };
}

function modelRequestTimeForStep(events: TraceEvent[], stepId: string | null, before: number): number | null {
  const candidates = events
    .filter((event) => event.type === 'model.request' || event.type === 'model.request.prepared' || event.type === 'model.request.sent')
    .filter((event) => {
      const eventStepId = stepIdFromEvent(event);
      if (stepId && eventStepId && eventStepId !== stepId) return false;
      return new Date(event.occurredAt).getTime() <= before;
    })
    .sort((left, right) => new Date(left.occurredAt).getTime() - new Date(right.occurredAt).getTime());
  const last = candidates.at(-1);
  return last ? new Date(last.occurredAt).getTime() : null;
}

export function expandMessageStreamToTimelineItems(
  message: TaskExecutionMessageLike,
  events: TraceEvent[],
  index: number,
  attemptHint?: number,
  reservedJournalToolKeys: Set<string> = new Set(),
): { items: TimelineItem[]; coveredToolCallIds: Set<string> } {
  const parts = messageParts(message);
  if (!parts.length) return { items: [], coveredToolCallIds: new Set() };

  const messageEnd = new Date(message.createdAt ?? Date.now()).getTime();
  const stepId = message.stepId ?? null;
  const startTime = modelRequestTimeForStep(events, stepId, messageEnd) ?? messageEnd - parts.length * 1_000;
  const { startedAt: toolStartedAt, completedAt: toolCompletedAt } = toolEventTimes(events);
  const schedule = buildJournalToolSchedule(events);
  const usedJournalKeys = new Set(reservedJournalToolKeys);
  const coveredToolCallIds = new Set<string>();
  const toolTimings = new Map<number, ReturnType<typeof resolveStreamToolJournalTiming>>();

  for (const [partIndex, part] of parts.entries()) {
    if (part.type !== 'tool-call') continue;
    const timing = resolveStreamToolJournalTiming(
      part.toolCall?.id,
      part.toolCall?.name ?? 'Ferramenta',
      stepId,
      schedule,
      toolStartedAt,
      toolCompletedAt,
      usedJournalKeys,
    );
    toolTimings.set(partIndex, timing);
    if (timing.journalKey) coveredToolCallIds.add(timing.journalKey);
    else if (part.toolCall?.id) coveredToolCallIds.add(part.toolCall.id);
  }

  const items: TimelineItem[] = [];
  let cursor = startTime;
  let lastToolCompletedAt: number | null = null;

  for (const [partIndex, part] of parts.entries()) {
    if (part.type === 'activity') {
      const occurredAt = new Date(cursor + 1);
      cursor = occurredAt.getTime();
      items.push({
        id: `message-${message.id ?? index}:activity:${part.activity.id ?? partIndex}`,
        occurredAt,
        order: 100_000 + index * 100 + partIndex,
        stepId,
        attemptHint,
        kind: 'system',
        title: eventLabel(`context.compaction.${part.activity.status === 'done' ? 'completed' : part.activity.status === 'error' ? 'failed' : 'started'}`),
        preview: part.activity.summary?.slice(0, 180),
        content: <AgentMsgPartsList parts={[part]} compact={false} />,
      });
      continue;
    }

    if (part.type === 'tool-call') {
      const toolCallId = part.toolCall?.id;
      const toolName = part.toolCall?.name ?? 'Ferramenta';
      const input = part.toolCall?.input ?? '';
      const output = part.toolCall?.out;
      const status = part.toolCall?.status;
      const timing = toolTimings.get(partIndex);
      const started = timing?.started;
      const completed = timing?.completed;
      const occurredAt = new Date(started ?? cursor + 1);
      cursor = completed ?? started ?? cursor + 1;
      lastToolCompletedAt = completed ?? started ?? lastToolCompletedAt;
      items.push({
        id: `message-${message.id ?? index}:tool:${toolCallId ?? partIndex}`,
        occurredAt,
        order: 100_000 + index * 100 + partIndex,
        stepId,
        attemptHint,
        kind: 'tool',
        title: toolName,
        subtitle: status === 'error' ? 'falhou' : status === 'running' ? 'em execução' : 'concluída',
        preview: (status === 'error' || status === 'denied' ? output : input)?.slice(0, 180),
        content: (
          <AgentMsgPartsList
            compact={false}
            parts={[
              {
                type: 'tool-call',
                toolCall: {
                  id: toolCallId,
                  name: toolName,
                  input,
                  out: output,
                  status: status === 'error' ? 'error' : status === 'running' ? 'running' : 'done',
                },
              },
            ]}
          />
        ),
      });
      continue;
    }

    if (part.type === 'reasoning' || part.type === 'text') {
      const text = part.text.trim();
      if (!text) continue;
      const nextToolStart = parts.slice(partIndex + 1).reduce<number | null>((earliest, candidate, offset) => {
        if (candidate.type !== 'tool-call') return earliest;
        const candidateIndex = partIndex + 1 + offset;
        const started = toolTimings.get(candidateIndex)?.started;
        if (started == null) return earliest;
        return earliest == null ? started : Math.min(earliest, started);
      }, null);
      const minTime = Math.max(cursor + 1, startTime + 1, (lastToolCompletedAt ?? 0) + 1);
      const maxTime = nextToolStart != null ? nextToolStart - 1 : messageEnd;
      const occurredAt = new Date(Math.min(maxTime, minTime));
      cursor = occurredAt.getTime();
      items.push({
        id: `message-${message.id ?? index}:${part.type}:${partIndex}`,
        occurredAt,
        order: 100_000 + index * 100 + partIndex,
        stepId,
        attemptHint,
        kind: 'message',
        title: part.type === 'reasoning' ? 'Raciocínio' : 'Resposta',
        preview: text.slice(0, 180),
        content: <AgentMsgPartsList parts={[{ type: part.type, text }]} compact={false} />,
      });
    }
  }

  return { items, coveredToolCallIds };
}

function asText(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (value === null || value === undefined) return undefined;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export function eventLabel(type: string): string {
  return (
    (
      {
        'task.started': 'Task iniciada',
        'task.completed': 'Task concluída',
        'task.terminal': 'Resultado terminal confirmado',
        'step.started': 'Step iniciado',
        'step.completed': 'Step concluído',
        'step.failed': 'Step falhou',
        'model.request': 'Interação enviada ao modelo',
        'model.request.prepared': 'Chamada ao modelo preparada',
        'model.request.sent': 'Chamada enviada ao modelo',
        'model.response': 'Resposta do modelo concluída',
        'model.response.completed': 'Resposta do modelo concluída',
        'model.response.failed': 'Chamada ao modelo falhou',
        'model.failed': 'Chamada ao modelo falhou',
        'model.fallback': 'Provider falhou; fallback acionado',
        'model.stream.idle_timeout': 'Provider ficou sem responder',
        'generation.interrupted': 'Geração interrompida',
        'context.compacted': 'Contexto compactado',
        'context.compaction_failed': 'Compactação do contexto falhou',
        'context.compaction.started': 'Compressão de contexto iniciada',
        'context.compaction.completed': 'Compressão de contexto concluída',
        'context.compaction.failed': 'Compressão de contexto falhou',
        'execution.abandoned': 'Execução anterior substituída',
        'workspace.created': 'Workspace preparado',
      } as Record<string, string>
    )[type] ?? type
  );
}

export function toolEventCorrelationKey(event: Pick<TraceEvent, 'toolCallId' | 'sourceReference' | 'payload'>): string | null {
  const payloadId = event.payload?.toolCallId;
  if (event.toolCallId) return event.toolCallId;
  if (typeof payloadId === 'string' && payloadId) return payloadId;
  return event.sourceReference?.match(/^stream:tool-(?:call|result|error):(.+)$/)?.[1] ?? null;
}

export function resolveEventSnapshot(event: TraceEvent, snapshots: ContextSnapshot[]): ContextSnapshot | undefined {
  const payloadSnapshotId = typeof event.payload?.snapshotId === 'string' ? event.payload.snapshotId : undefined;
  return snapshots.find(
    (snapshot) =>
      snapshot.id === payloadSnapshotId ||
      snapshot.requestPreparedEventId === event.id ||
      (Boolean(event.modelCallId) && snapshot.modelCallId === event.modelCallId),
  );
}

export function mergeTraceDetails(
  details: Array<{ events?: TraceEvent[]; snapshots?: ContextSnapshot[]; responsePartBatches?: ResponsePartBatch[] } | null | undefined>,
): {
  events: TraceEvent[];
  snapshots: ContextSnapshot[];
  responsePartBatches: ResponsePartBatch[];
} {
  return {
    events: details
      .flatMap((detail) => detail?.events ?? [])
      .sort((left, right) => new Date(left.occurredAt).getTime() - new Date(right.occurredAt).getTime() || left.sequence - right.sequence),
    snapshots: details.flatMap((detail) => detail?.snapshots ?? []),
    responsePartBatches: details.flatMap((detail) => detail?.responsePartBatches ?? []),
  };
}

function partTextFromPayload(payload: Record<string, unknown>): string {
  if (typeof payload.text === 'string') return payload.text;
  if (typeof payload.textDelta === 'string') return payload.textDelta;
  return '';
}

function toolNameFromPayload(payload: Record<string, unknown>): string {
  if (typeof payload.toolName === 'string' && payload.toolName) return payload.toolName;
  if (typeof payload.name === 'string' && payload.name) return payload.name;
  return 'Ferramenta';
}

function isNarrativeStreamPartType(type: string): boolean {
  return type === 'reasoning-delta' || type === 'reasoning' || type === 'text-delta' || type === 'text';
}

function isCompactionStreamPartType(type: string): boolean {
  return type === 'context-compaction-started' || type === 'context-compaction-completed' || type === 'context-compaction-failed';
}

function stepIdFromEvent(event: TraceEvent): string | null {
  if (event.stepId) return event.stepId;
  const payloadStepId = event.payload?.stepId;
  return typeof payloadStepId === 'string' ? payloadStepId : null;
}

function isJournalToolEventType(type: string): boolean {
  return type === 'tool.call' || type.startsWith('tool.call.');
}

function isJournalCompactionEventType(type: string): boolean {
  return type.startsWith('context.compaction');
}

export function expandResponsePartBatches(
  batches: ResponsePartBatch[],
  events: TraceEvent[],
): {
  items: TimelineItem[];
  coveredToolCallIds: Set<string>;
  coveredCompactionModelCallIds: Set<string>;
  coveredMessageIds: Set<string>;
} {
  const stepIdByModelCall = new Map<string, string | null>();
  for (const event of events) {
    if (!event.modelCallId) continue;
    const stepId = stepIdFromEvent(event);
    if (stepId) stepIdByModelCall.set(event.modelCallId, stepId);
  }

  const parts = batches
    .filter((batch) => batch.bodyState === 'available' && batch.parts?.length)
    .flatMap((batch) => (batch.parts ?? []).map((part) => ({ batch, part })))
    .sort((left, right) => left.part.partIndex - right.part.partIndex);

  const coveredToolCallIds = new Set<string>();
  const coveredCompactionModelCallIds = new Set<string>();
  const coveredMessageIds = new Set(
    batches.filter((batch) => batch.bodyState === 'available' && batch.parts?.length && batch.messageId).map((batch) => batch.messageId as string),
  );

  const pendingTools = new Map<string, TimelineItem>();
  const items: TimelineItem[] = [];

  for (const { batch, part } of parts) {
    const stepId = stepIdByModelCall.get(batch.modelCallId) ?? null;
    const occurredAt = new Date(part.occurredAt);
    const order = part.partIndex;
    const payload = part.payload ?? {};

    if (isNarrativeStreamPartType(part.type)) {
      const text = partTextFromPayload(payload).trim();
      if (!text) continue;
      const isReasoning = part.type === 'reasoning-delta' || part.type === 'reasoning';
      items.push({
        id: `batch-${batch.id}:${part.partIndex}`,
        occurredAt,
        order,
        stepId,
        kind: 'message',
        title: isReasoning ? 'Raciocínio' : 'Resposta',
        preview: text.slice(0, 180),
        content: <AgentMsgPartsList parts={[{ type: isReasoning ? 'reasoning' : 'text', text }]} compact={false} />,
      });
      continue;
    }

    if (part.type === 'tool-call') {
      const toolCallId = part.toolCallId ?? (typeof payload.toolCallId === 'string' ? payload.toolCallId : undefined);
      const toolName = toolNameFromPayload(payload);
      const input = asText(payload.input ?? payload.args) ?? '';
      const item: TimelineItem = {
        id: `batch-${batch.id}:${part.partIndex}`,
        occurredAt,
        order,
        stepId,
        kind: 'tool',
        title: toolName,
        subtitle: 'em execução',
        preview: input.slice(0, 180),
        content: (
          <AgentMsgPartsList
            compact={false}
            parts={[{ type: 'tool-call', toolCall: { id: toolCallId, name: toolName, input, status: 'running' } }]}
          />
        ),
      };
      items.push(item);
      if (toolCallId) coveredToolCallIds.add(toolCallId);
      if (toolCallId) pendingTools.set(toolCallId, item);
      continue;
    }

    if (part.type === 'tool-result' || part.type === 'tool-error') {
      const toolCallId = part.toolCallId ?? (typeof payload.toolCallId === 'string' ? payload.toolCallId : undefined);
      if (toolCallId) coveredToolCallIds.add(toolCallId);
      const toolName = toolNameFromPayload(payload);
      const output = asText(payload.output ?? payload.result ?? payload.error) ?? '';
      const existing = toolCallId ? pendingTools.get(toolCallId) : undefined;
      if (existing) {
        existing.subtitle = part.type === 'tool-error' ? 'falhou' : 'concluída';
        existing.content = (
          <AgentMsgPartsList
            compact={false}
            parts={[
              {
                type: 'tool-call',
                toolCall: {
                  id: toolCallId,
                  name: toolName,
                  input: existing.preview ?? '',
                  out: output,
                  status: part.type === 'tool-error' ? 'error' : 'done',
                },
              },
            ]}
          />
        );
        continue;
      }
      items.push({
        id: `batch-${batch.id}:${part.partIndex}`,
        occurredAt,
        order,
        stepId,
        kind: 'tool',
        title: toolName,
        subtitle: part.type === 'tool-error' ? 'falhou' : 'concluída',
        preview: output.slice(0, 180),
        content: (
          <AgentMsgPartsList
            compact={false}
            parts={[
              {
                type: 'tool-call',
                toolCall: {
                  id: toolCallId,
                  name: toolName,
                  input: '',
                  out: output,
                  status: part.type === 'tool-error' ? 'error' : 'done',
                },
              },
            ]}
          />
        ),
      });
      continue;
    }

    if (isCompactionStreamPartType(part.type)) {
      coveredCompactionModelCallIds.add(batch.modelCallId);
      items.push({
        id: `batch-${batch.id}:${part.partIndex}`,
        occurredAt,
        order,
        stepId,
        kind: 'system',
        title: eventLabel(part.type.replace(/-/g, '.')),
        preview: asText(payload.summary ?? payload.error),
        content: Object.keys(payload).length ? <pre style={payloadStyle}>{JSON.stringify(payload, null, 2)}</pre> : undefined,
      });
    }
  }

  return { items, coveredToolCallIds, coveredCompactionModelCallIds, coveredMessageIds };
}

function buildTimeline(
  events: TraceEvent[],
  snapshots: ContextSnapshot[],
  messages: TaskExecutionMessageLike[],
  originalTaskInput?: string | null,
  responsePartBatches: ResponsePartBatch[] = [],
): TimelineItem[] {
  const { items: batchItems, coveredToolCallIds, coveredCompactionModelCallIds, coveredMessageIds } = expandResponsePartBatches(
    responsePartBatches,
    events,
  );
  const messageExpansions: Array<{ index: number; expanded: ReturnType<typeof expandMessageStreamToTimelineItems> }> = [];
  const currentAttemptByStep = new Map<string, number>();
  for (const [index, message] of messages.entries()) {
    if (message.id && coveredMessageIds.has(message.id)) continue;
    const messageStepId = message.stepId ?? null;
    const currentAttempt = messageStepId ? (currentAttemptByStep.get(messageStepId) ?? 0) : 0;
    const attemptHint = messageStepId && message.role === 'user' ? currentAttempt + 1 : currentAttempt || undefined;
    if (messageStepId && attemptHint) currentAttemptByStep.set(messageStepId, attemptHint);
    if (message.role === 'assistant' && (message.streamParts?.length ?? 0) > 0) {
      const expanded = expandMessageStreamToTimelineItems(message, events, index, attemptHint, coveredToolCallIds);
      for (const journalKey of expanded.coveredToolCallIds) coveredToolCallIds.add(journalKey);
      if (expanded.items.length > 0) messageExpansions.push({ index, expanded });
    }
  }

  const results = events.filter((event) => event.type === 'tool.result' || event.type === 'tool.call.completed');
  const resultByKey = new Map(
    results.flatMap((event) => {
      const key = toolEventCorrelationKey(event);
      return key ? [[key, event] as const] : [];
    }),
  );
  const items: TimelineItem[] = [...batchItems];
  if (originalTaskInput?.trim())
    items.push({
      id: 'mission',
      occurredAt: new Date(0),
      order: 0,
      stepId: null,
      kind: 'step',
      title: 'Missão recebida',
      preview: originalTaskInput.slice(0, 180),
      content: <pre style={payloadStyle}>{originalTaskInput}</pre>,
    });

  const skipWorkflowOnly = new Set(['task.started', 'task.completed', 'task.terminal']);

  for (const event of events) {
    if (results.includes(event) || event.type === 'response.part') continue;
    if (skipWorkflowOnly.has(event.type)) continue;
    const correlationKey = toolEventCorrelationKey(event);
    if (correlationKey && coveredToolCallIds.has(correlationKey) && isJournalToolEventType(event.type)) continue;
    if (event.modelCallId && coveredCompactionModelCallIds.has(event.modelCallId) && isJournalCompactionEventType(event.type)) continue;
    const payload = event.payload ?? {};
    const payloadStepId = typeof payload.stepId === 'string' ? payload.stepId : null;
    if (isJournalToolEventType(event.type)) {
      const result = correlationKey ? resultByKey.get(correlationKey) : undefined;
      const toolName = typeof payload.toolName === 'string' ? payload.toolName : 'Ferramenta';
      const input = asText(payload.input ?? payload.args) ?? '';
      const output = asText(result?.payload?.output ?? result?.payload?.result ?? payload.error);
      const failed = event.type === 'tool.call.failed';
      items.push({
        id: event.id,
        occurredAt: new Date(event.occurredAt),
        order: event.sequence,
        stepId: event.stepId ?? payloadStepId,
        kind: 'tool',
        title: toolName,
        subtitle: failed ? 'falhou' : result ? 'concluída' : 'sem resultado registrado',
        preview: ((failed ? output : input) ?? '').slice(0, 180),
        content: (
          <AgentMsgPartsList
            compact={false}
            parts={[
              {
                type: 'tool-call',
                toolCall: {
                  id: event.toolCallId ?? undefined,
                  name: toolName,
                  input,
                  out: output,
                  status: failed ? 'error' : result ? 'done' : 'running',
                },
              },
            ]}
          />
        ),
      });
      continue;
    }
    const snapshot = resolveEventSnapshot(event, snapshots);
    const isError = event.type.includes('failed') || event.type.includes('error');
    const isModel = event.type === 'model.request' || event.type === 'model.request.prepared';
    const isCompactionCompleted = event.type === 'context.compaction.completed' || event.type === 'context.compacted';
    const compactionSummary = typeof payload.summary === 'string' ? payload.summary : undefined;
    const fallbackUsed = payload.fallbackUsed === true;
    items.push({
      id: event.id,
      occurredAt: new Date(event.occurredAt),
      order: event.sequence,
      stepId: event.stepId ?? payloadStepId ?? snapshot?.stepId ?? null,
      kind: isError ? 'error' : isModel ? 'model' : event.type.startsWith('step.') || event.type.startsWith('task.') ? 'step' : 'system',
      title: eventLabel(event.type),
      subtitle: isModel && snapshot?.context.kind === 'context-compaction-request' ? 'Compactação de contexto' : undefined,
      preview: isModel
        ? `System prompt, messages, skills, tools, memória, anexos e configuração enviados${snapshot?.transportCaptureLevel === 'exact_transport' ? ' (transporte exato).' : '.'}`
        : asText(payload.summary ?? payload.error ?? payload.reason),
      content:
        isCompactionCompleted && compactionSummary ? (
          <details>
            <summary style={rawSummaryStyle}>{fallbackUsed ? 'Contexto de fallback usado' : 'Contexto resumido pelo modelo'}</summary>
            <pre style={payloadStyle}>{compactionSummary}</pre>
          </details>
        ) : snapshot ? (
          <pre style={payloadStyle}>{JSON.stringify(snapshot.context, null, 2)}</pre>
        ) : Object.keys(payload).length ? (
          <pre style={payloadStyle}>{JSON.stringify(payload, null, 2)}</pre>
        ) : undefined,
      defaultOpen: isModel,
    });
  }

  for (const { expanded } of messageExpansions) {
    items.push(...expanded.items);
  }

  currentAttemptByStep.clear();
  for (const [index, message] of messages.entries()) {
    if (message.id && coveredMessageIds.has(message.id)) continue;
    if (messageExpansions.some((entry) => entry.index === index)) continue;
    const messageStepId = message.stepId ?? null;
    const currentAttempt = messageStepId ? (currentAttemptByStep.get(messageStepId) ?? 0) : 0;
    const attemptHint = messageStepId && message.role === 'user' ? currentAttempt + 1 : currentAttempt || undefined;
    if (messageStepId && attemptHint) currentAttemptByStep.set(messageStepId, attemptHint);

    const parts = mergeNarrativeParts(messageParts(message));
    const body = {
      id: message.id,
      role: message.role,
      stepId: message.stepId,
      content: message.content,
      input: message.input,
      output: message.output,
      streamParts: message.streamParts,
      createdAt: message.createdAt,
    };
    const preview = [message.input, message.output, asText(message.content)]
      .filter((value): value is string => typeof value === 'string' && Boolean(value.trim()))
      .join(' ')
      .slice(0, 180);
    items.push({
      id: `message-${message.id ?? index}`,
      occurredAt: new Date(message.createdAt ?? Date.now()),
      order: 100_000 + index,
      stepId: messageStepId,
      attemptHint,
      kind: 'message',
      title: `Message · ${message.role ?? 'unknown'}`,
      preview,
      content: (
        <div style={{ display: 'grid', gap: 10 }}>
          {parts.length > 0 && <AgentMsgPartsList parts={parts} compact={false} />}
          <details>
            <summary style={rawSummaryStyle}>Ver entidade completa</summary>
            <pre style={payloadStyle}>{JSON.stringify(body, null, 2)}</pre>
          </details>
        </div>
      ),
    });
  }
  return items.sort((left, right) => left.occurredAt.getTime() - right.occurredAt.getTime() || left.order - right.order);
}

function timestampOf(value: string | Date | undefined): number | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.getTime();
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(value) ? `${value.replace(' ', 'T')}Z` : value;
  const timestamp = Date.parse(normalized);
  return Number.isNaN(timestamp) ? null : timestamp;
}

export function resolveTimelineRecord(
  item: Pick<TimelineItem, 'stepId' | 'attemptHint' | 'occurredAt'>,
  records: StepExecutionRecord[],
): StepExecutionRecord | undefined {
  if (!item.stepId) return undefined;
  const candidates = records.filter((record) => record.stepId === item.stepId);
  if (item.attemptHint) {
    const hinted = candidates.find((record) => record.attempt === item.attemptHint);
    if (hinted) return hinted;
  }
  const occurredAt = item.occurredAt.getTime();
  const withinWindow = [...candidates]
    .sort((left, right) => (timestampOf(right.startedAt) ?? 0) - (timestampOf(left.startedAt) ?? 0))
    .find((record) => {
      const startedAt = timestampOf(record.startedAt);
      const completedAt = timestampOf(record.completedAt);
      return startedAt !== null && occurredAt >= startedAt && (completedAt === null || occurredAt <= completedAt + 1_000);
    });
  if (withinWindow) return withinWindow;
  return (
    [...candidates]
      .filter((record) => {
        const startedAt = timestampOf(record.startedAt);
        return startedAt !== null && startedAt <= occurredAt;
      })
      .sort((left, right) => (timestampOf(right.startedAt) ?? 0) - (timestampOf(left.startedAt) ?? 0))[0] ?? candidates[0]
  );
}

function formatTimestamp(date: Date): string {
  if (date.getTime() === 0) return 'início';
  return Number.isNaN(date.getTime())
    ? 'horário indisponível'
    : date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
}

export function TaskActivityTimeline({
  task,
  records,
  messages,
  originalTaskInput,
}: {
  task: TaskLike;
  records: StepExecutionRecord[];
  messages: TaskExecutionMessageLike[];
  originalTaskInput?: string | null;
}) {
  const projectId = task.projectId as string;
  const runsQuery = trpc.executionTraceRouter.listExecutionRuns.useQuery(
    { projectId, taskId: task.id, limit: 100 },
    {
      enabled: Boolean(projectId && task.id),
      refetchInterval: (query) => (query.state.data?.runs.some((run) => run.status === 'running') ? 1_000 : false),
    },
  );
  const runs = runsQuery.data?.runs ?? [];
  const traceQueries = trpc.useQueries((t) =>
    runs.map((run) =>
      t.executionTraceRouter.queryExecutionTrace({ projectId, traceId: run.id }, { refetchInterval: run.status === 'running' ? 1_000 : false }),
    ),
  );
  const { events, snapshots, responsePartBatches } = mergeTraceDetails(
    traceQueries.map((query) =>
      query.data
        ? {
            events: query.data.events as TraceEvent[],
            snapshots: query.data.snapshots as ContextSnapshot[],
            responsePartBatches: query.data.responsePartBatches as ResponsePartBatch[],
          }
        : null,
    ),
  );
  const traceError = traceQueries.find((query) => query.isError)?.error;
  if ((runsQuery.isLoading || traceQueries.some((query) => query.isLoading)) && messages.length === 0)
    return <div style={emptyStyle}>Carregando atividade dos agentes…</div>;
  if (runsQuery.isError) return <div style={{ ...emptyStyle, color: 'var(--lk-err)' }}>Não foi possível listar os journals: {runsQuery.error.message}</div>;
  if (traceError) return <div style={{ ...emptyStyle, color: 'var(--lk-err)' }}>Não foi possível carregar o journal: {traceError.message}</div>;
  return (
    <AgentActivityTimeline
      events={events}
      snapshots={snapshots}
      responsePartBatches={responsePartBatches}
      records={records}
      messages={messages}
      originalTaskInput={originalTaskInput}
    />
  );
}

export function AgentActivityTimeline({
  events,
  snapshots,
  responsePartBatches = [],
  records = [],
  messages = [],
  originalTaskInput,
  scopeTitle = 'Task',
  scopeSubtitle = 'Contexto geral da execução',
  grouped = true,
}: {
  events: TraceEvent[];
  snapshots: ContextSnapshot[];
  responsePartBatches?: ResponsePartBatch[];
  records?: StepExecutionRecord[];
  messages?: TaskExecutionMessageLike[];
  originalTaskInput?: string | null;
  scopeTitle?: string;
  scopeSubtitle?: string;
  grouped?: boolean;
}) {
  const items = useMemo(
    () => buildTimeline(events, snapshots, messages, originalTaskInput, responsePartBatches),
    [events, snapshots, messages, originalTaskInput, responsePartBatches],
  );
  const groups = useMemo(() => buildActivityGroups(items, records, scopeTitle, scopeSubtitle), [items, records, scopeSubtitle, scopeTitle]);
  const timeline = useMemo(() => buildInterleavedActivityTimeline(groups, records), [groups, records]);

  if (items.length === 0) return <div style={emptyStyle}>Nenhuma atividade detalhada foi registrada.</div>;
  if (!grouped) {
    return (
      <div style={flatTimelineStyle}>
        {items.map((item) => (
          <TimelineRow key={item.id} item={item} />
        ))}
      </div>
    );
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {timeline.map((entry) =>
        entry.kind === 'group' ? (
          <ActivityGroupPanel key={entry.group.key} group={entry.group} />
        ) : (
          <SubagencyActivityGroupPanel key={entry.group.key} group={entry.group} />
        ),
      )}
    </div>
  );
}

function countActivityGroupActions(group: ActivityGroup): number {
  return group.items.length + group.children.reduce((sum, child) => sum + countActivityGroupActions(child), 0);
}

function countSubagencyActivityActions(group: SubagencyActivityGroup): number {
  return (
    group.groups.reduce((sum, entry) => sum + countActivityGroupActions(entry), 0) +
    group.children.reduce((sum, entry) => sum + countSubagencyActivityActions(entry), 0)
  );
}

function ActivityGroupPanel({ group, nested = false }: { group: ActivityGroup; nested?: boolean }) {
  return (
    <details open style={{ ...groupStyle, ...(nested ? nestedGroupStyle : {}) }}>
      <summary style={groupSummaryStyle}>
        <span style={{ display: 'grid', gap: 2, minWidth: 0 }}>
          <strong style={{ fontSize: nested ? 13 : 13.5 }}>{group.title}</strong>
          <span style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>
            {group.subtitle} · {countActivityGroupActions(group)} ações
          </span>
        </span>
        <Icon name="Chev" size="sm" />
      </summary>
      <div style={groupBodyStyle}>
        {group.items.map((item) => (
          <TimelineRow key={item.id} item={item} />
        ))}
        {group.children.length > 0 && (
          <div style={nestedGroupsStyle}>
            {group.children.map((child) => (
              <ActivityGroupPanel key={child.key} group={child} nested />
            ))}
          </div>
        )}
      </div>
    </details>
  );
}

function SubagencyActivityGroupPanel({ group, nested = false }: { group: SubagencyActivityGroup; nested?: boolean }) {
  const children = buildSubagencyActivityChildren(group);
  return (
    <details open style={{ ...subagencyActivityGroupStyle, ...(nested ? nestedGroupStyle : {}) }}>
      <summary style={groupSummaryStyle}>
        <span style={{ display: 'grid', gap: 2, minWidth: 0 }}>
          <strong style={{ fontSize: nested ? 13 : 13.5 }}>Subagência · {group.agencyName}</strong>
          <span style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>
            {group.wrapperStepName} · Tentativa {group.wrapperAttempt} · {countSubagencyActivityActions(group)} ações
          </span>
        </span>
        <Icon name="Chev" size="sm" />
      </summary>
      <div style={groupBodyStyle}>
        {children.map((entry) =>
          entry.kind === 'group' ? (
            <ActivityGroupPanel key={entry.group.key} group={entry.group} nested />
          ) : (
            <SubagencyActivityGroupPanel key={entry.group.key} group={entry.group} nested />
          ),
        )}
      </div>
    </details>
  );
}

function TimelineRow({ item }: { item: TimelineItem }) {
  return (
    <details open={item.defaultOpen} style={rowStyle}>
      <summary style={rowSummaryStyle}>
        <span aria-hidden="true" style={{ width: 8, height: 8, marginTop: 5, borderRadius: 999, flexShrink: 0, background: kindTone[item.kind] }} />
        <Icon name={item.kind === 'tool' ? 'Console' : item.kind === 'message' ? 'Chat' : item.kind === 'error' ? 'Activity' : 'Play'} size="sm" />
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
            <strong style={{ fontSize: 13 }}>{item.title}</strong>
            <span style={{ fontSize: 11, color: 'var(--lk-fg-3)', fontFamily: 'var(--lk-ff-mono)' }}>{formatTimestamp(item.occurredAt)}</span>
          </span>
          {item.preview && <span style={previewStyle}>{item.preview}</span>}
        </span>
        {item.content && <Icon name="Chev" size="sm" />}
      </summary>
      {item.content && <div style={rowBodyStyle}>{item.content}</div>}
    </details>
  );
}

const payloadStyle: CSSProperties = {
  margin: 0,
  padding: 12,
  maxHeight: 520,
  overflow: 'auto',
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
  borderRadius: 7,
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg-2)',
  fontFamily: 'var(--lk-ff-mono)',
  fontSize: 12,
  lineHeight: 1.55,
};
const rawSummaryStyle: CSSProperties = { cursor: 'pointer', color: 'var(--lk-fg-2)', fontSize: 12, fontWeight: 600 };
const groupStyle: CSSProperties = { border: '1px solid var(--lk-border-strong)', borderRadius: 10, background: 'var(--lk-panel)', overflow: 'hidden' };
const subagencyActivityGroupStyle: CSSProperties = {
  border: '1px solid var(--lk-accent)',
  borderRadius: 10,
  background: 'color-mix(in oklab, var(--lk-accent) 6%, var(--lk-panel))',
  overflow: 'hidden',
};
const groupSummaryStyle: CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  gap: 12,
  padding: '12px 14px',
  cursor: 'pointer',
  listStyle: 'none',
  background: 'var(--lk-bg-2)',
};
const groupBodyStyle: CSSProperties = { display: 'grid', gap: 7, padding: 10, borderTop: '1px solid var(--lk-border)' };
const nestedGroupStyle: CSSProperties = { borderColor: 'var(--lk-border)', background: 'var(--lk-bg)' };
const nestedGroupsStyle: CSSProperties = { display: 'grid', gap: 8, paddingTop: 4 };
const flatTimelineStyle: CSSProperties = { display: 'grid', gap: 7 };
const rowStyle: CSSProperties = { border: '1px solid var(--lk-border)', borderRadius: 8, background: 'var(--lk-panel)', overflow: 'hidden' };
const rowSummaryStyle: CSSProperties = { display: 'flex', alignItems: 'flex-start', gap: 9, padding: '10px 11px', cursor: 'pointer', listStyle: 'none' };
const previewStyle: CSSProperties = { display: 'block', marginTop: 3, color: 'var(--lk-fg-2)', fontSize: 12, lineHeight: 1.45, overflowWrap: 'anywhere' };
const rowBodyStyle: CSSProperties = { padding: 11, borderTop: '1px solid var(--lk-border)' };
const emptyStyle: CSSProperties = { padding: 16, border: '1px solid var(--lk-border-strong)', borderRadius: 8, color: 'var(--lk-fg-2)', fontSize: 13 };
