import { type CSSProperties, createContext, type ReactNode, useContext, useMemo, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ActionSurfaceDetails } from '@/client/lilka/components/molecules/ActionSurfaceDetails';
import { AgentMsgPartsList } from '@/client/lilka/components/molecules/AgentMsg';
import type { AgentMsgPart } from '@/client/lilka/components/molecules/AgentMsg/AgentMsg.helpers';
import {
  ExecutionDisclosureContext,
  ExecutionDisclosureDefaultContext,
  ToolPresentationSecretsContext,
} from '@/client/lilka/components/molecules/AgentMsg/ExecutionPresentation';
import { GenerationMetricsView } from '@/client/lilka/components/molecules/AgentMsg/GenerationMetricsView';
import { ToolErrorControls } from '@/client/lilka/components/molecules/AgentMsg/ToolErrorControls';
import { CognitiveOperationDetails, cognitiveEventPresentation } from '@/client/lilka/components/molecules/CognitiveOperationDetails';
import { useConversationPresentation, usePresentationDisclosure } from '@/client/lilka/contexts/ConversationPresentationContext';
import { resolveAgentMsgParts } from '@/client/lilka/features/chat/components/MessagesList/MessagesList';
import type { StepExecutionRecord, TaskExecutionMessageLike, TaskLike } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import { sortStepExecutions } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import { UI_LOCALE, t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { parseActionSurfaceActivity } from '@/client/lilka/utils/action-surface-activity';
import { parseCognitiveOperationActivity } from '@/client/lilka/utils/cognitive-operation-activity';
import { inferToolOutputStatus } from '@/client/lilka/utils/infer-tool-output-status';
import type { ConversationResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';
import { appendNarrativeText } from '@/shared/helpers/narrative-text.helper';
import { collectPresentationSecrets, redactPresentationText } from '@/shared/helpers/presentation-redaction.helper';
import { Grid, Inline, Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';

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
  attention?: boolean;
  awaitingConfirmation?: boolean;
  isResponse?: boolean;
};

export type ActivityGroup = {
  executionSummary?: string;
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
    return left.sortIndex - right.sortIndex || left.title.localeCompare(right.title, UI_LOCALE);
  });
}

function buildSubagencyActivityChildren(
  group: SubagencyActivityGroup,
): Array<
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

export function formatRecordExecutionSummary(record: StepExecutionRecord): string {
  const state = {
    running: uiText('chat.running.5e1461'),
    completed: uiText('console.completed.dbeb4d'),
    failed: uiText('components.failed.fb6ff5'),
    skipped: uiText('components.ignored.488f1c'),
  }[record.status];
  const elapsed = record.startedAt && record.completedAt ? Date.parse(record.completedAt) - Date.parse(record.startedAt) : Number.NaN;
  return Number.isFinite(elapsed) && elapsed >= 0
    ? uiText('task-workflow.in.s.aa929c', { value0: state, value1: (elapsed / 1000).toFixed(1) })
    : uiText('task-workflow.time.unavailable.7ef77f', { value0: state });
}

export function buildActivityGroups(items: TimelineItem[], records: StepExecutionRecord[], scopeTitle: string, scopeSubtitle: string): ActivityGroup[] {
  const sortedRecords = sortStepExecutions(records);
  const agentRecords = sortedRecords.filter(isAgentStep);
  const sortedRecordIndex = new Map<StepExecutionRecord, number>();
  sortedRecords.forEach((record, index) => {
    sortedRecordIndex.set(record, index);
  });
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
      executionSummary: record ? formatRecordExecutionSummary(record) : undefined,
      title: record?.stepName ?? (key === 'task' ? scopeTitle : `Step ${key.slice(0, 8)}`),
      subtitle: record?.agentName
        ? uiText('task-workflow.agent.c7daa1', {
            value0: record.agentName,
            value1: record.attempt ? uiText('task-workflow.attempt.2863a4', { value0: record.attempt }) : '',
          })
        : scopeSubtitle,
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
    const key = record ? recordGroupKey(record, recordIndex) : item.stepId ? `${item.stepId}:attempt:${item.attemptHint ?? 1}` : 'task';
    ensureGroup(key, record).items.push(item);
  }

  for (const record of sortedRecords) {
    if (!record.parentStepId) continue;
    const childIndex = resolveRecordIndex(record);
    const childKey = recordGroupKey(record, childIndex);
    const parentRecord = sortedRecords.find((candidate) => candidate.stepId === record.parentStepId && (candidate.attempt ?? 1) === (record.attempt ?? 1));
    const parentKey = parentRecord ? recordGroupKey(parentRecord, resolveRecordIndex(parentRecord)) : `${record.parentStepId}:attempt:${record.attempt ?? 1}`;
    ensureGroup(parentKey, parentRecord);
    ensureGroup(childKey, record);
  }

  const childKeys = new Set<string>();
  for (const record of sortedRecords) {
    if (!record.parentStepId) continue;
    const childIndex = resolveRecordIndex(record);
    const childKey = recordGroupKey(record, childIndex);
    const parentRecord = sortedRecords.find((candidate) => candidate.stepId === record.parentStepId && (candidate.attempt ?? 1) === (record.attempt ?? 1));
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
    if (part.type === 'tool-call' || part.type === 'activity' || part.type === 'acp-user-prompt' || part.type === 'a2ui') continue;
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
    const toolName = typeof payload.toolName === 'string' && payload.toolName ? payload.toolName : uiText('components.tool.d4dfd0');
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

  const pendingToolIds = new Set(
    parts.flatMap((part) =>
      part.type === 'acp-user-prompt' && !part.resolved && (part.prompt.status === 'pending' || part.prompt.status === 'submitting') && part.prompt.toolCallId
        ? [part.prompt.toolCallId]
        : [],
    ),
  );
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
      part.toolCall?.name ?? uiText('components.tool.d4dfd0'),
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
    if (part.type === 'acp-user-prompt') {
      items.push({
        id: `message-${message.id ?? index}:prompt:${part.prompt.requestId}`,
        occurredAt: new Date(++cursor),
        order: 100_000 + index * 100 + partIndex,
        stepId,
        attemptHint,
        kind: 'system',
        title: uiText('components.user.input.requested.1d4d9c'),
        attention: !part.resolved && (part.prompt.status === 'pending' || part.prompt.status === 'submitting'),
        content: <AgentMsgPartsList parts={[part]} compact={false} />,
      });
      continue;
    }
    if (part.type === 'activity') {
      const occurredAt = new Date(cursor + 1);
      cursor = occurredAt.getTime();
      if (part.activity.kind === 'action-surface') {
        items.push({
          id: `action-surface:${part.activity.id}`,
          occurredAt,
          order: 100_000 + index * 100 + partIndex,
          stepId,
          attemptHint,
          kind: 'system',
          title: `Action Surface · ${part.activity.payload.phase}`,
          content: <ActionSurfaceDetails activity={part.activity} />,
        });
        continue;
      }
      if (part.activity.kind === 'cognitive-operation') {
        if (events.some((event) => event.type === 'cognitive.operation' && event.payload?.eventId === part.activity.id)) continue;
        const event = { type: 'cognitive.operation', payload: part.activity.payload };
        const presentation = cognitiveEventPresentation(event);
        if (presentation)
          items.push({
            id: `cognitive:${part.activity.id}`,
            occurredAt,
            order: 100_000 + index * 100 + partIndex,
            stepId,
            attemptHint,
            kind: presentation.attention ? 'error' : 'system',
            attention: presentation.attention,
            title: presentation.title,
            preview: presentation.summary,
            content: <CognitiveOperationDetails event={event} />,
          });
        continue;
      }
      items.push({
        id: `message-${message.id ?? index}:activity:${part.activity.id ?? partIndex}`,
        occurredAt,
        order: 100_000 + index * 100 + partIndex,
        stepId,
        attemptHint,
        kind: 'system',
        attention: part.activity.status === 'error',
        title: eventLabel(`context.compaction.${part.activity.status === 'done' ? 'completed' : part.activity.status === 'error' ? 'failed' : 'started'}`),
        preview: part.activity.summary?.slice(0, 180),
        content: <AgentMsgPartsList parts={[part]} compact={false} />,
      });
      continue;
    }

    if (part.type === 'tool-call') {
      const toolCallId = part.toolCall?.id;
      const toolName = part.toolCall?.name ?? uiText('components.tool.d4dfd0');
      const input = part.toolCall?.input ?? '';
      const output = part.toolCall?.out;
      const status = part.toolCall?.status;
      const awaitingConfirmation = Boolean(toolCallId && pendingToolIds.has(toolCallId));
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
        attention: awaitingConfirmation || status === 'error' || status === 'denied',
        awaitingConfirmation,
        subtitle: awaitingConfirmation
          ? uiText('components.awaiting.confirmation.d1ce0a')
          : status === 'denied'
            ? uiText('components.denied.5ee239')
            : status === 'error'
              ? uiText('components.failed.5599c7')
              : status === 'running'
                ? uiText('components.running.bb3647')
                : uiText('components.completed.8fb556'),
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
                  status: status === 'denied' ? 'denied' : status === 'error' ? 'error' : status === 'running' ? 'running' : 'done',
                  awaitingConfirmation,
                  startedAt: started == null ? undefined : new Date(started).toISOString(),
                  completedAt: completed == null ? undefined : new Date(completed).toISOString(),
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
        isResponse: part.type === 'text',
        title: part.type === 'reasoning' ? uiText('components.reasoning.b25905') : uiText('components.response.40f5bf'),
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
        'task.started': uiText('components.task.started.177f24'),
        'memory.context.degraded': uiText('history.controls.memoryDegraded'),
        'task.completed': uiText('inbox.task.completed.99cb53'),
        'task.terminal': uiText('components.terminal.outcome.confirmed.7b8065'),
        'step.started': uiText('components.step.started.f8a2bb'),
        'step.completed': uiText('task-workflow.step.completed.a97ae9'),
        'step.failed': uiText('components.step.failed.aba404'),
        'model.request': uiText('task-workflow.interaction.sent.to.the.model.6bb955'),
        'model.request.prepared': uiText('task-workflow.model.call.prepared.56737f'),
        'model.request.sent': uiText('task-workflow.call.sent.to.the.model.b86911'),
        'model.response': uiText('task-workflow.model.response.completed.a353e6'),
        'model.decision': uiText('task-workflow.model.decision.9f21ac'),
        'model.response.completed': uiText('task-workflow.model.response.completed.a353e6'),
        'model.response.failed': uiText('task-workflow.model.call.failed.d29523'),
        'model.failed': uiText('task-workflow.model.call.failed.d29523'),
        'model.fallback': uiText('components.provider.failed.fallback.activated.e94d13'),
        'model.continuation_handoff': uiText('task-workflow.continuation.handoff.between.providers.7a6e75'),
        'model.stream.idle_timeout': uiText('task-workflow.provider.stopped.responding.478069'),
        'generation.interrupted': uiText('task-workflow.generation.interrupted.471812'),
        'context.compacted': uiText('components.context.compressed.2fbd61'),
        'context.compaction_failed': uiText('task-workflow.context.compaction.failed.8d6f93'),
        'context.compaction.started': uiText('task-workflow.context.compression.started.2656a8'),
        'context.compaction.completed': uiText('task-workflow.context.compression.completed.a8dc25'),
        'context.compaction.failed': uiText('task-workflow.context.compression.failed.fbc1e7'),
        'message.persisted': uiText('components.message.saved.fc5c68'),
        'message.accepted': uiText('components.message.received.0d110d'),
        'execution.started': uiText('task-workflow.execution.started.e77feb'),
        'execution.completed': uiText('task-workflow.execution.completed.312548'),
        'execution.failed': uiText('task-workflow.execution.failed.70b1e2'),
        'execution.abandoned': uiText('task-workflow.previous.execution.replaced.19ba9a'),
        'workspace.created': uiText('components.workspace.prepared.20952b'),
      } as Record<string, string>
    )[type] ?? type
  );
}

/**
 * Bookkeeping / no-action trace events that carry no useful information for the user.
 * They are filtered out of the Activity timeline in `buildTimeline`. Keep this list
 * conservative — never add errors, tool activity, model decisions, responses, or user
 * prompts. Extend it as new purely-persistence event types appear.
 */
export const HIDDEN_TIMELINE_EVENT_TYPES = new Set<string>([
  // Pure persistence bookkeeping — no action the viewer cares about.
  'message.persisted',
  'message.accepted',
  // Internal model-call plumbing. The dispatch markers show nothing actionable; the
  // meaningful signal is the `model.decision` (System 1), the `model.request` context
  // snapshot (generative), or the streamed response/tool activity.
  'model.request.prepared',
  'model.request.sent',
  // Internal run markers with no user-facing meaning.
  'system-one.graph.started',
  'hook.model-run.started',
]);

/**
 * Hook lifecycle events (`hook.action.started` / `hook.action.completed`) are only
 * worth showing when the action actually did something the viewer can act on. A
 * started/completed pair with no payload beyond identifiers is noise, so we hide it.
 */
function isMeaninglessHookEvent(event: { type: string; payload?: Record<string, unknown> | null }): boolean {
  if (event.type !== 'hook.action.started' && event.type !== 'hook.action.completed') return false;
  const payload = event.payload ?? {};
  // Keep only hook events that carry a human-meaningful summary/output/error.
  const meaningful = ['summary', 'output', 'error', 'result', 'message'].some((key) => {
    const value = payload[key];
    return typeof value === 'string' ? value.trim().length > 0 : value != null && value !== '';
  });
  return !meaningful;
}

/**
 * Derives a concise, human-readable preview for a `model.decision` event: the chosen
 * candidate on success, or the error on failure. Falls back to a compact request hint.
 */
export function modelDecisionPreview(payload: Record<string, unknown>): string | undefined {
  if (typeof payload.error === 'string' && payload.error) return uiText('task-workflow.model.decision.failed.2b8d55', { value0: payload.error });
  const response = payload.response;
  const chosen = extractDecisionChoice(response);
  if (chosen) return uiText('task-workflow.model.decision.chose.7c4e10', { value0: chosen });
  const responseText = asText(response);
  return responseText ? responseText.slice(0, 180) : undefined;
}

function extractDecisionChoice(response: unknown): string | undefined {
  if (!response || typeof response !== 'object') return typeof response === 'string' ? response : undefined;
  const record = response as Record<string, unknown>;
  for (const key of ['choice', 'selectedId', 'answer', 'id', 'value', 'text']) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number') return String(value);
  }
  return undefined;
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
  return uiText('components.tool.d4dfd0');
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
  messages: TaskExecutionMessageLike[] = [],
): {
  items: TimelineItem[];
  coveredToolCallIds: Set<string>;
  coveredCompactionModelCallIds: Set<string>;
  coveredMessageIds: Set<string>;
} {
  const persistedParts = new Map<string, Map<string, Record<string, unknown>>>();
  for (const message of messages) {
    if (!message.id) continue;
    const byCallAndType = new Map<string, Record<string, unknown>>();
    for (const raw of message.streamParts ?? []) {
      const source = raw as Record<string, unknown>;
      if (typeof source.toolCallId === 'string' && (source.type === 'tool-call' || source.type === 'tool-result' || source.type === 'tool-error'))
        byCallAndType.set(`${source.toolCallId}:${source.type}`, source);
    }
    persistedParts.set(message.id, byCallAndType);
  }
  const stepIdByModelCall = new Map<string, string | null>();
  for (const event of events) {
    if (!event.modelCallId) continue;
    const stepId = stepIdFromEvent(event);
    if (stepId) stepIdByModelCall.set(event.modelCallId, stepId);
  }

  const streamKey = (batch: ResponsePartBatch) => `${batch.modelCallId}:${batch.messageId ?? ''}`;
  const parts = batches
    .filter((batch) => batch.bodyState === 'available' && batch.parts?.length)
    .flatMap((batch) => (batch.parts ?? []).map((part) => ({ batch, part })));
  const streamStarts = new Map<string, number>();
  for (const { batch, part } of parts) {
    const key = streamKey(batch);
    streamStarts.set(key, Math.min(streamStarts.get(key) ?? Infinity, new Date(part.occurredAt).getTime()));
  }
  parts.sort((left, right) => {
    const a = streamKey(left.batch),
      b = streamKey(right.batch);
    return a === b ? left.part.partIndex - right.part.partIndex : streamStarts.get(a)! - streamStarts.get(b)! || a.localeCompare(b);
  });

  const coveredToolCallIds = new Set<string>();
  const coveredCompactionModelCallIds = new Set<string>();
  const coveredMessageIds = new Set(
    batches.filter((batch) => batch.bodyState === 'available' && batch.parts?.length && batch.messageId).map((batch) => batch.messageId as string),
  );

  const pendingTools = new Map<string, { item: TimelineItem; input: string; startedAt: string }>();
  const items: TimelineItem[] = [];
  let pendingNarrative: {
    id: string;
    streamKey: string;
    occurredAt: Date;
    order: number;
    stepId: string | null;
    isReasoning: boolean;
    text: string;
  } | null = null;

  const flushPendingNarrative = () => {
    if (!pendingNarrative?.text.trim()) {
      pendingNarrative = null;
      return;
    }
    const { id, occurredAt, order, stepId, isReasoning, text } = pendingNarrative;
    items.push({
      id,
      occurredAt,
      order,
      stepId,
      kind: 'message',
      isResponse: !isReasoning,
      title: isReasoning ? uiText('components.reasoning.b25905') : uiText('components.response.40f5bf'),
      preview: text.slice(0, 180),
      content: <AgentMsgPartsList parts={[{ type: isReasoning ? 'reasoning' : 'text', text }]} compact={false} />,
    });
    pendingNarrative = null;
  };

  for (const { batch, part } of parts) {
    const stepId = stepIdByModelCall.get(batch.modelCallId) ?? null;
    const occurredAt = new Date(part.occurredAt);
    const order = part.partIndex;
    const recorded = part.payload ?? {};
    const callId = part.toolCallId ?? (typeof recorded.toolCallId === 'string' ? recorded.toolCallId : undefined);
    const payload = (batch.messageId && callId ? persistedParts.get(batch.messageId)?.get(`${callId}:${part.type}`) : undefined) ?? recorded;

    if (isNarrativeStreamPartType(part.type)) {
      const text = partTextFromPayload(payload);
      if (!text) continue;
      const isReasoning = part.type === 'reasoning-delta' || part.type === 'reasoning';
      if (
        pendingNarrative &&
        pendingNarrative.isReasoning === isReasoning &&
        pendingNarrative.stepId === stepId &&
        pendingNarrative.streamKey === streamKey(batch)
      ) {
        pendingNarrative.text = part.type.endsWith('-delta') ? pendingNarrative.text + text : appendNarrativeText(pendingNarrative.text, text);
        continue;
      }
      flushPendingNarrative();
      pendingNarrative = {
        id: `batch-${batch.id}:${part.partIndex}`,
        streamKey: streamKey(batch),
        occurredAt,
        order,
        stepId,
        isReasoning,
        text,
      };
      continue;
    }

    flushPendingNarrative();

    if (part.type === 'action-surface') {
      const activity = parseActionSurfaceActivity(payload);
      if (activity && !items.some((item) => item.id === `action-surface:${activity.id}`))
        items.push({
          id: `action-surface:${activity.id}`,
          occurredAt,
          order,
          stepId,
          kind: 'system',
          title: `Action Surface · ${activity.payload.phase}`,
          content: <ActionSurfaceDetails activity={activity} />,
        });
      continue;
    }
    if (part.type === 'cognitive-operation') {
      const activity = parseCognitiveOperationActivity(payload);
      if (!activity || events.some((event) => event.type === 'cognitive.operation' && event.payload?.eventId === activity.id)) continue;
      if (items.some((item) => item.id === `cognitive:${activity.id}`)) continue;
      const event = { type: 'cognitive.operation', payload: activity.payload };
      const presentation = cognitiveEventPresentation(event);
      if (presentation)
        items.push({
          id: `cognitive:${activity.id}`,
          occurredAt,
          order,
          stepId,
          kind: presentation.attention ? 'error' : 'system',
          attention: presentation.attention,
          title: presentation.title,
          preview: presentation.summary,
          content: <CognitiveOperationDetails event={event} />,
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
        subtitle: uiText('components.running.bb3647'),
        preview: input.slice(0, 180),
        content: (
          <AgentMsgPartsList
            compact={false}
            parts={[{ type: 'tool-call', toolCall: { id: toolCallId, name: toolName, input, status: 'running', startedAt: occurredAt.toISOString() } }]}
          />
        ),
      };
      items.push(item);
      if (toolCallId) {
        coveredToolCallIds.add(toolCallId);
        pendingTools.set(`${streamKey(batch)}:${toolCallId}`, { item, input, startedAt: occurredAt.toISOString() });
      }
      continue;
    }

    if (part.type === 'tool-result' || part.type === 'tool-error') {
      const toolCallId = part.toolCallId ?? (typeof payload.toolCallId === 'string' ? payload.toolCallId : undefined);
      if (toolCallId) coveredToolCallIds.add(toolCallId);
      const existing = toolCallId ? pendingTools.get(`${streamKey(batch)}:${toolCallId}`) : undefined;
      const toolName =
        typeof payload.toolName === 'string' || typeof payload.name === 'string'
          ? toolNameFromPayload(payload)
          : (existing?.item.title ?? uiText('components.tool.d4dfd0'));
      const output =
        asText(payload.output ?? payload.result ?? payload.error) ??
        (Object.keys(payload).length ? JSON.stringify(payload, null, 2) : uiText('task-workflow.output.content.is.not.available.in.this.record.43c4ff'));
      const status = part.type === 'tool-error' ? 'error' : (inferToolOutputStatus(output) ?? 'done');
      const item: TimelineItem = existing?.item ?? { id: `batch-${batch.id}:${part.partIndex}`, occurredAt, order, stepId, kind: 'tool', title: toolName };
      item.subtitle =
        status === 'denied'
          ? uiText('components.denied.5ee239')
          : status === 'error'
            ? uiText('components.failed.5599c7')
            : uiText('components.completed.8fb556');
      item.attention = status === 'error' || status === 'denied';
      item.preview = (item.attention ? output : (existing?.input ?? output)).slice(0, 180);
      item.content = (
        <AgentMsgPartsList
          compact={false}
          parts={[
            {
              type: 'tool-call',
              toolCall: {
                id: toolCallId,
                name: toolName,
                input: existing?.input ?? '',
                out: output,
                status,
                startedAt: existing?.startedAt,
                completedAt: occurredAt.toISOString(),
              },
            },
          ]}
        />
      );
      if (!existing) items.push(item);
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

  flushPendingNarrative();

  return { items, coveredToolCallIds, coveredCompactionModelCallIds, coveredMessageIds };
}

export function buildTimeline(
  events: TraceEvent[],
  snapshots: ContextSnapshot[],
  messages: TaskExecutionMessageLike[],
  originalTaskInput?: string | null,
  responsePartBatches: ResponsePartBatch[] = [],
): TimelineItem[] {
  const {
    items: batchItems,
    coveredToolCallIds,
    coveredCompactionModelCallIds,
    coveredMessageIds,
  } = expandResponsePartBatches(responsePartBatches, events, messages);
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
      title: uiText('task-workflow.mission.received.1679f9'),
      preview: originalTaskInput.slice(0, 180),
      content: <pre style={payloadStyle}>{originalTaskInput}</pre>,
    });

  const skipWorkflowOnly = new Set(['task.started', 'task.completed', 'task.terminal']);

  for (const event of events) {
    if (results.includes(event) || event.type === 'response.part') continue;
    if (skipWorkflowOnly.has(event.type)) continue;
    // Drop purely-persistence / no-action bookkeeping events (e.g. message.persisted,
    // message.accepted) so they never become timeline rows.
    if (HIDDEN_TIMELINE_EVENT_TYPES.has(event.type)) continue;
    // Drop hook lifecycle pairs that carry no meaningful, user-facing payload.
    if (isMeaninglessHookEvent(event)) continue;
    const correlationKey = toolEventCorrelationKey(event);
    if (correlationKey && coveredToolCallIds.has(correlationKey) && isJournalToolEventType(event.type)) continue;
    if (event.modelCallId && coveredCompactionModelCallIds.has(event.modelCallId) && isJournalCompactionEventType(event.type)) continue;
    const payload = event.payload ?? {};
    const payloadStepId = typeof payload.stepId === 'string' ? payload.stepId : null;
    if (isJournalToolEventType(event.type)) {
      const result = correlationKey ? resultByKey.get(correlationKey) : undefined;
      const toolName = typeof payload.toolName === 'string' ? payload.toolName : uiText('components.tool.d4dfd0');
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
        attention: failed,
        subtitle: failed
          ? uiText('components.failed.5599c7')
          : result
            ? uiText('components.completed.8fb556')
            : uiText('task-workflow.no.result.recorded.e803a5'),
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
    if (event.type === 'model.decision') {
      items.push({
        id: event.id,
        occurredAt: new Date(event.occurredAt),
        order: event.sequence,
        stepId: event.stepId ?? payloadStepId,
        kind: typeof payload.error === 'string' && payload.error ? 'error' : 'model',
        attention: typeof payload.error === 'string' && Boolean(payload.error),
        title: eventLabel(event.type),
        preview: modelDecisionPreview(payload),
        content: <pre style={payloadStyle}>{JSON.stringify(payload, null, 2)}</pre>,
      });
      continue;
    }
    const snapshot = resolveEventSnapshot(event, snapshots);
    const cognitive = cognitiveEventPresentation(event);
    if (cognitive) {
      items.push({
        id: event.id,
        occurredAt: new Date(event.occurredAt),
        order: event.sequence,
        stepId: event.stepId ?? payloadStepId ?? snapshot?.stepId ?? null,
        attention: cognitive.attention,
        kind: cognitive.attention ? 'error' : 'system',
        title: cognitive.title,
        preview: cognitive.summary,
        content: <CognitiveOperationDetails event={event} />,
      });
      continue;
    }
    const isError = event.type.includes('failed') || event.type.includes('error') || event.type === 'generation.interrupted';
    const isModel = event.type === 'model.request' || event.type === 'model.request.prepared';
    const isCompactionCompleted = event.type === 'context.compaction.completed' || event.type === 'context.compacted';
    const compactionSummary = typeof payload.summary === 'string' ? payload.summary : undefined;
    const fallbackUsed = payload.fallbackUsed === true;
    items.push({
      id: event.id,
      occurredAt: new Date(event.occurredAt),
      order: event.sequence,
      stepId: event.stepId ?? payloadStepId ?? snapshot?.stepId ?? null,
      attention: ['generation.interrupted', 'execution.cancelled', 'task.cancelled', 'permission.requested', 'approval.requested', 'acp-user-prompt'].includes(
        event.type,
      ),
      kind: isError ? 'error' : isModel ? 'model' : event.type.startsWith('step.') || event.type.startsWith('task.') ? 'step' : 'system',
      title: eventLabel(event.type),
      subtitle: isModel && snapshot?.context.kind === 'context-compaction-request' ? uiText('task-workflow.context.compaction.8f962b') : undefined,
      preview: isModel
        ? uiText('task-workflow.system.prompt.messages.skills.tools.memory.attachments.and.6940c1', {
            value0: snapshot?.transportCaptureLevel === 'exact_transport' ? ' (transporte exato).' : '.',
          })
        : asText(payload.summary ?? payload.error ?? payload.reason ?? payload.message),
      content:
        isCompactionCompleted && compactionSummary ? (
          <details>
            <summary style={rawSummaryStyle}>
              {fallbackUsed ? uiText('components.fallback.context.used.174808') : uiText('components.context.summarized.by.the.model.88a33c')}
            </summary>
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
    // The Activity timeline shows what the AGENT did. A user prompt (and bare system
    // bookkeeping messages) are not agent activity — the prompt is already visible in
    // the conversation itself — so they are omitted here as noise.
    if (message.role === 'user' || message.role === 'system') continue;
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
      isResponse: message.role === 'assistant',
      title: uiText('task-workflow.message.c2b82e', {
        value0:
          {
            user: uiText('task-workflow.user.96dd38'),
            assistant: uiText('components.assistant.fc0cd5'),
            system: uiText('components.system.2bd603'),
            tool: uiText('components.tool.5918c9'),
          }[message.role ?? ''] ??
          message.role ??
          uiText('components.unknown.origin.111ee9'),
      }),
      preview,
      content: (
        <Grid gap={10}>
          {parts.length > 0 && <AgentMsgPartsList parts={parts} compact={false} />}
          <details>
            <summary style={rawSummaryStyle}>{uiText('components.view.full.entity.1526f8')}</summary>
            <pre style={payloadStyle}>{JSON.stringify(body, null, 2)}</pre>
          </details>
        </Grid>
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
  if (date.getTime() === 0) return uiText('task-workflow.start.521162');
  return Number.isNaN(date.getTime())
    ? uiText('task-workflow.time.unavailable.589a12')
    : date.toLocaleTimeString(UI_LOCALE, { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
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
    return <div style={emptyStyle}>{uiText('conversation-debugger.loading.agent.activity.d573b2')}</div>;
  if (runsQuery.isError)
    return (
      <div style={{ ...emptyStyle, color: 'var(--lk-err)' }}>
        {uiText('task-workflow.could.not.list.journals.7c7f30')} {runsQuery.error.message}
      </div>
    );
  if (traceError)
    return (
      <div style={{ ...emptyStyle, color: 'var(--lk-err)' }}>
        {uiText('task-workflow.could.not.load.journal.70c4aa')} {traceError.message}
      </div>
    );
  return (
    <AgentActivityTimeline
      presentationKey={`${projectId}:${task.id}:activity`}
      events={events}
      snapshots={snapshots}
      responsePartBatches={responsePartBatches}
      records={records}
      messages={messages}
      originalTaskInput={originalTaskInput}
    />
  );
}

const TimelineMetrics = createContext<{ records: StepExecutionRecord[]; messages: TaskExecutionMessageLike[] }>({ records: [], messages: [] });
const TimelinePresentationKey = createContext<string | undefined>(undefined);

export function AgentActivityTimeline({
  presentationKey,
  events,
  snapshots,
  responsePartBatches = [],
  records = [],
  messages = [],
  originalTaskInput,
  scopeTitle = 'Task',
  scopeSubtitle = uiText('task-workflow.overall.execution.context.7cf0a4'),
  grouped = true,
  showToolbar = true,
}: {
  presentationKey?: string;
  events: TraceEvent[];
  snapshots: ContextSnapshot[];
  responsePartBatches?: ResponsePartBatch[];
  records?: StepExecutionRecord[];
  messages?: TaskExecutionMessageLike[];
  originalTaskInput?: string | null;
  scopeTitle?: string;
  scopeSubtitle?: string;
  grouped?: boolean;
  showToolbar?: boolean;
}) {
  const presentationSecrets = useMemo(() => collectPresentationSecrets(messages), [messages]);
  const root = useRef<HTMLDivElement>(null);
  const [onlyErrors, setOnlyErrors] = useState(false);
  const allItems = useMemo(
    () => buildTimeline(events, snapshots, messages, originalTaskInput, responsePartBatches),
    [events, snapshots, messages, originalTaskInput, responsePartBatches],
  );
  const items = useMemo(
    () => allItems.filter((item) => !onlyErrors || item.kind !== 'tool' || (item.attention && !item.awaitingConfirmation)),
    [allItems, onlyErrors],
  );
  const groups = useMemo(() => buildActivityGroups(items, records, scopeTitle, scopeSubtitle), [items, records, scopeSubtitle, scopeTitle]);
  const timeline = useMemo(() => buildInterleavedActivityTimeline(groups, records), [groups, records]);

  const preference = useConversationPresentation();
  const prefix = presentationKey ?? `timeline:${items[0]?.id ?? 'empty'}`;
  const groupKeys: string[] = [];
  const collect = (group: ActivityGroup) => {
    groupKeys.push(`group:${group.key}`);
    group.children.forEach(collect);
  };
  const collectSub = (group: SubagencyActivityGroup) => {
    groupKeys.push(`subagency:${group.key}`);
    group.groups.forEach(collect);
    group.children.forEach(collectSub);
  };
  timeline.forEach((entry) => {
    entry.kind === 'group' ? collect(entry.group) : collectSub(entry.group);
  });
  const setAll = (open: boolean) =>
    preference?.setExpansions(
      Object.fromEntries(
        [
          ...items.map((item) => `${prefix}:item:${item.id}`),
          ...groupKeys.map((key) => `${prefix}:${key}`),
          ...Object.keys(preference.expansions).filter((key) => key.startsWith(`${prefix}:`)),
        ].map((key) => [key, open]),
      ),
    );
  if (items.length === 0) return <div style={emptyStyle}>{uiText('task-workflow.no.detailed.activity.was.recorded.835fe9')}</div>;
  return (
    <ToolPresentationSecretsContext.Provider value={presentationSecrets}>
      <TimelineMetrics.Provider value={{ records, messages }}>
        <TimelinePresentationKey.Provider value={prefix}>
          <div ref={root} style={{ display: 'grid', gap: showToolbar ? 8 : 0 }}>
            {showToolbar && (
              <>
                <Inline gap={8} align="stretch" wrap>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setAll(true)}>
                    {uiText('components.expand.all.90a16c')}
                  </Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setAll(false)}>
                    {uiText('components.collapse.all.66e596')}
                  </Button>
                </Inline>
                {allItems.some((item) => item.kind === 'tool') && (
                  <ToolErrorControls
                    root={root}
                    count={allItems.filter((item) => item.kind === 'tool' && item.attention && !item.awaitingConfirmation).length}
                    onlyErrors={onlyErrors}
                    onFilter={setOnlyErrors}
                    selector='summary[data-tool-error="true"]'
                  />
                )}
              </>
            )}
            {!grouped ? (
              <div style={flatTimelineStyle}>
                {items.map((item) => (
                  <TimelineRow key={item.id} item={item} />
                ))}
              </div>
            ) : (
              <Stack gap={10}>
                {timeline.map((entry) =>
                  entry.kind === 'group' ? (
                    <ActivityGroupPanel key={entry.group.key} group={entry.group} />
                  ) : (
                    <SubagencyActivityGroupPanel key={entry.group.key} group={entry.group} />
                  ),
                )}
              </Stack>
            )}
          </div>
        </TimelinePresentationKey.Provider>
      </TimelineMetrics.Provider>
    </ToolPresentationSecretsContext.Provider>
  );
}

function countActivityGroupActions(group: ActivityGroup): number {
  return group.items.filter((item) => item.kind === 'tool').length + group.children.reduce((sum, child) => sum + countActivityGroupActions(child), 0);
}

function countSubagencyActivityActions(group: SubagencyActivityGroup): number {
  return (
    group.groups.reduce((sum, entry) => sum + countActivityGroupActions(entry), 0) +
    group.children.reduce((sum, entry) => sum + countSubagencyActivityActions(entry), 0)
  );
}

function attentionItems(group: ActivityGroup): TimelineItem[] {
  return [...group.items.filter((item) => item.attention || item.kind === 'error' || item.isResponse), ...group.children.flatMap(attentionItems)];
}
function useTimelineDisclosure(id: string, defaultOpen: boolean) {
  const prefix = useContext(TimelinePresentationKey);
  return usePresentationDisclosure(prefix ? `${prefix}:${id}` : undefined, defaultOpen);
}
function ActivityGroupPanel({ group, nested = false }: { group: ActivityGroup; nested?: boolean }) {
  const preference = useConversationPresentation();
  const metricSource = useContext(TimelineMetrics);
  const record = resolveActivityGroupRecord(group, metricSource.records);
  const metricMessages = metricSource.messages.filter(
    (message) =>
      message.role === 'assistant' &&
      (record
        ? resolveTimelineRecord({ stepId: message.stepId ?? null, occurredAt: new Date(message.createdAt ?? 0) }, metricSource.records) === record
        : group.key === 'task' && !message.stepId),
  );
  const [open, setOpen] = useTimelineDisclosure(`group:${group.key}`, preference?.mode === 'detailed');
  return (
    <div style={{ display: 'grid', gap: 7 }}>
      <details
        open={open}
        onToggle={(event) => {
          if (event.currentTarget.open !== open) setOpen(event.currentTarget.open);
        }}
        style={{ ...groupStyle, ...(nested ? nestedGroupStyle : {}) }}
      >
        <summary style={groupSummaryStyle}>
          <span style={{ display: 'grid', gap: 2, minWidth: 0 }}>
            <strong style={{ fontSize: nested ? 13 : 13.5 }}>{group.title}</strong>
            <span style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>
              {group.executionSummary ? `${group.executionSummary} · ` : ''}
              {group.subtitle} · {countActivityGroupActions(group)} {uiText('task-workflow.actions.b6c286')}
            </span>
          </span>
          <Icon name="Chev" size="sm" />
        </summary>
        <div style={groupBodyStyle}>
          {group.items.map((item) => (
            <TimelineRow key={item.id} item={item} />
          ))}
          {group.children.map((child) => (
            <ActivityGroupPanel key={child.key} group={child} nested />
          ))}
        </div>
      </details>
      {!open && attentionItems(group).map((item) => <TimelineRow key={item.id} item={item} />)}
      {preference?.showMetrics &&
        metricMessages.map((message, index) => (
          <GenerationMetricsView
            key={message.id ?? index}
            outputText={message.output ?? (typeof message.content === 'string' ? message.content : undefined)}
            telemetry={message.generationMetrics}
            usage={message.usage as Parameters<typeof GenerationMetricsView>[0]['usage']}
            duration={
              record?.startedAt && record.completedAt
                ? `${Math.max(0, new Date(record.completedAt).getTime() - new Date(record.startedAt).getTime()) / 1000} s`
                : undefined
            }
            streaming={false}
          />
        ))}
    </div>
  );
}
function SubagencyActivityGroupPanel({ group, nested = false }: { group: SubagencyActivityGroup; nested?: boolean }) {
  const preference = useConversationPresentation();
  const [open, setOpen] = useTimelineDisclosure(`subagency:${group.key}`, preference?.mode === 'detailed');
  const children = buildSubagencyActivityChildren(group);
  const errors = (value: SubagencyActivityGroup): TimelineItem[] => [...value.groups.flatMap(attentionItems), ...value.children.flatMap(errors)];
  return (
    <div style={{ display: 'grid', gap: 7 }}>
      <details
        open={open}
        onToggle={(event) => {
          if (event.currentTarget.open !== open) setOpen(event.currentTarget.open);
        }}
        style={{ ...subagencyActivityGroupStyle, ...(nested ? nestedGroupStyle : {}) }}
      >
        <summary style={groupSummaryStyle}>
          <span style={{ display: 'grid', gap: 2, minWidth: 0 }}>
            <strong style={{ fontSize: nested ? 13 : 13.5 }}>
              {uiText('task-workflow.subagency.908f2e')} {group.agencyName}
            </strong>
            <span style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>
              {group.wrapperStepName} {uiText('components.attempt.e156a6')} {group.wrapperAttempt} · {countSubagencyActivityActions(group)}{' '}
              {uiText('task-workflow.actions.b6c286')}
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
      {!open && errors(group).map((item) => <TimelineRow key={item.id} item={item} />)}
    </div>
  );
}
function TimelineRow({ item }: { item: TimelineItem }) {
  const secrets = useContext(ToolPresentationSecretsContext);
  const prefix = useContext(TimelinePresentationKey);
  const preference = useConversationPresentation();
  const [open, setOpen] = useTimelineDisclosure(
    `item:${item.id}`,
    Boolean(item.attention || item.kind === 'error' || (item.defaultOpen && item.kind === 'message') || preference?.mode === 'detailed'),
  );
  if (item.isResponse)
    return (
      <section aria-label={uiText('components.response.recorded.5e70cf')} style={rowStyle}>
        <div style={rowSummaryStyle}>
          <strong>{item.kind === 'tool' ? redactPresentationText(item.title, secrets) : item.title}</strong>
        </div>
        <div style={rowBodyStyle}>{item.content}</div>
      </section>
    );
  return (
    <details
      open={open}
      onToggle={(event) => {
        if (event.currentTarget.open !== open) setOpen(event.currentTarget.open);
      }}
      style={rowStyle}
    >
      <summary style={rowSummaryStyle} data-tool-error={item.kind === 'tool' && Boolean(item.attention) && !item.awaitingConfirmation}>
        <span aria-hidden="true" style={{ width: 8, height: 8, marginTop: 5, borderRadius: 999, flexShrink: 0, background: kindTone[item.kind] }} />
        <Icon name={item.kind === 'tool' ? 'Console' : item.kind === 'message' ? 'Chat' : item.kind === 'error' ? 'Activity' : 'Play'} size="sm" />
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
            <Text as="strong" size={13}>{item.kind === 'tool' ? redactPresentationText(item.title, secrets) : item.title}</Text>
            {item.subtitle && <span>{item.subtitle}</span>}
            <Text as="span" size={11} tone="muted" style={{ fontFamily: 'var(--lk-ff-mono)' }}>{formatTimestamp(item.occurredAt)}</Text>
          </span>
          {item.preview && <span style={previewStyle}>{redactPresentationText(item.preview, secrets)}</span>}
        </span>
        {item.content && <Icon name="Chev" size="sm" />}
      </summary>
      {item.content && (
        <div style={rowBodyStyle}>
          <ExecutionDisclosureDefaultContext.Provider value={open}>
            <ExecutionDisclosureContext.Provider value={prefix ? `${prefix}:item:${item.id}:content` : undefined}>
              {item.content}
            </ExecutionDisclosureContext.Provider>
          </ExecutionDisclosureDefaultContext.Provider>
        </div>
      )}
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
const _nestedGroupsStyle: CSSProperties = { display: 'grid', gap: 8, paddingTop: 4 };
const flatTimelineStyle: CSSProperties = { display: 'grid', gap: 7 };
const rowStyle: CSSProperties = { border: '1px solid var(--lk-border)', borderRadius: 8, background: 'var(--lk-panel)', overflow: 'hidden' };
const rowSummaryStyle: CSSProperties = { display: 'flex', alignItems: 'flex-start', gap: 9, padding: '10px 11px', cursor: 'pointer', listStyle: 'none' };
const previewStyle: CSSProperties = { display: 'block', marginTop: 3, color: 'var(--lk-fg-2)', fontSize: 12, lineHeight: 1.45, overflowWrap: 'anywhere' };
const rowBodyStyle: CSSProperties = { padding: 11, borderTop: '1px solid var(--lk-border)' };
const emptyStyle: CSSProperties = { padding: 16, border: '1px solid var(--lk-border-strong)', borderRadius: 8, color: 'var(--lk-fg-2)', fontSize: 13 };
