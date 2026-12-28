import type { AgentMsgPart } from '@/client/lilka/components/molecules/AgentMsg';
import type { StatusKind } from '@/client/lilka/components/molecules/StatusChip';
import { resolveAgentMsgParts } from '@/client/lilka/features/chat/components/MessagesList/MessagesList';
import {
  mapStepExecutionStatus,
  type StepExecutionRecord,
  sortStepExecutions,
  type TaskExecutionMessageLike,
  type TaskLike,
} from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import { extractSendTaskHandoffs, type SendTaskHandoffItem } from '@/client/lilka/features/task-workflow/utils/taskSendTaskHandoffs';
import type { ConversationResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';

export interface LineStationDefinition {
  id: string;
  name: string;
  agentName?: string | null;
  parentId?: string | null;
  allowedNextStepIds?: string[];
  stepKind?: string | null;
  subAgencyId?: string | null;
}

export interface LineCommentLike {
  id: string;
  stepId?: string | null;
  attempt?: number | null;
  authorType?: string | null;
  authorName?: string | null;
  body: string;
  evidence?: Array<{ kind: string; ref: string; label?: string }> | null;
  createdAt: Date | string;
  executionScope?: {
    agencyId: string | null;
    stepVisitId: string | null;
    invocationPath: NonNullable<StepExecutionRecord['invocationPath']>;
  } | null;
}

export interface LineStationProgressItem {
  id: string;
  index: number;
  name: string;
  agentName: string | null;
  status: StatusKind;
  visitsCount: number;
  returnCount: number;
  latestVisitKey: string | null;
}

export interface StationSubLineExecution {
  lineName: string;
  wrapperStationName: string;
  wrapperAttempt: number;
  entries: LineExecutionEntry[];
  stationCount: number;
}

export interface StationVisitModel {
  key: string;
  passNumber: number;
  stepId: string;
  stationName: string;
  agentName: string | null;
  status: StatusKind;
  attempt: number;
  isReturn: boolean;
  returnNumber: number;
  startedAt?: string;
  completedAt?: string;
  durationLabel: string | null;
  parts: AgentMsgPart[];
  fallbackOutput: string | null;
  previewText: string | null;
  comments: LineCommentLike[];
  usage?: Record<string, unknown> | null;
  generationMetrics?: unknown;
  parallelTracks: StationVisitModel[];
  subLine?: StationSubLineExecution | null;
  subLineMeta?: {
    lineName: string;
    wrapperStationName: string;
    wrapperAttempt: number;
  } | null;
}

export interface StationHandoffModel {
  id: string;
  fromStepId: string | null;
  targetStepId: string | null;
  fromStationName: string;
  toStationName: string;
  fromAgentName: string | null;
  toAgentName: string | null;
  direction: 'forward' | 'return' | 'terminal';
  returnIndex: number;
  instruction: string;
  createdAt: Date | string;
}

export type LineExecutionEntry = { kind: 'station'; visit: StationVisitModel } | { kind: 'handoff'; handoff: StationHandoffModel };

export interface LineExecutionModel {
  progress: LineStationProgressItem[];
  entries: LineExecutionEntry[];
  totalPasses: number;
  totalReturns: number;
  activeStationName: string | null;
  activeVisitKey: string | null;
  lastCompletedVisitKey: string | null;
}

const GENERIC_AGENT_LABELS = new Set(['agent', 'agente', 'next agent', 'próximo agente', 'proximo agente', 'siguiente agente']);

function isMeaningfulAgentName(value?: string | null): value is string {
  if (!value?.trim()) return false;
  return !GENERIC_AGENT_LABELS.has(value.trim().toLocaleLowerCase());
}

function parseTimestamp(value?: string | Date | null): number {
  if (!value) return Number.NaN;
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

function formatDurationMs(startedAt?: string, completedAt?: string): string | null {
  const start = parseTimestamp(startedAt);
  const end = parseTimestamp(completedAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  const ms = end - start;
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const mins = Math.floor(ms / 60_000);
  const secs = Math.round((ms % 60_000) / 1000);
  return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
}

function extractMessageText(message: TaskExecutionMessageLike): string {
  if (typeof message.output === 'string' && message.output.trim()) return message.output.trim();
  if (typeof message.content === 'string' && message.content.trim()) return message.content.trim();
  if (Array.isArray(message.content)) {
    return message.content
      .map((item) => (item && typeof item === 'object' && 'text' in item && typeof item.text === 'string' ? item.text : ''))
      .join('\n')
      .trim();
  }
  return '';
}

function resolveStationParts(messages: TaskExecutionMessageLike[], suppressSendTaskTool: boolean): AgentMsgPart[] {
  const allParts: AgentMsgPart[] = [];
  for (const message of messages) {
    if (message.role && message.role !== 'assistant') continue;
    const resolved = resolveAgentMsgParts(message as unknown as ConversationResponse['messages'][number]);
    if (resolved?.length) {
      for (const part of resolved) {
        if (suppressSendTaskTool && part.type === 'tool-call' && part.toolCall.name === 'send_task' && part.toolCall.status !== 'error') {
          continue;
        }
        allParts.push(part);
      }
      continue;
    }
    const text = extractMessageText(message);
    if (text) allParts.push({ type: 'text', text });
  }
  return allParts;
}

function extractPreview(
  parts: AgentMsgPart[],
  fallbackOutput: string | null,
  record?: StepExecutionRecord,
  outgoingInstruction?: string | null,
): string | null {
  const structuredCandidates = [record?.validation?.feedback?.trim(), record?.observations?.trim(), outgoingInstruction?.trim()].filter(
    (value): value is string => Boolean(value),
  );
  const lastText = [...parts].reverse().find((part): part is Extract<AgentMsgPart, { type: 'text' }> => part.type === 'text' && part.text.trim().length > 0);
  const candidate = structuredCandidates[0] ?? fallbackOutput?.trim() ?? lastText?.text.trim() ?? null;
  if (!candidate) return null;
  const singleLine = candidate.replace(/\s+/g, ' ').trim();
  return singleLine.length > 220 ? `${singleLine.slice(0, 217)}…` : singleLine;
}

function matchMessagesToRecord(
  record: StepExecutionRecord,
  allStepRecords: StepExecutionRecord[],
  messages: TaskExecutionMessageLike[],
): TaskExecutionMessageLike[] {
  let candidates = messages.filter((msg) => msg.stepId === record.stepId && (!msg.role || msg.role === 'assistant'));
  if (candidates.length === 0 && record.visitId?.startsWith('imported:')) {
    const start = parseTimestamp(record.startedAt);
    const end = parseTimestamp(record.completedAt);
    candidates = messages.filter((msg) => {
      if (msg.role && msg.role !== 'assistant') return false;
      if (msg.stepId) return false;
      const time = parseTimestamp(msg.createdAt);
      if (Number.isFinite(start) && Number.isFinite(end) && Number.isFinite(time)) {
        return time >= start - 500 && time <= end + 500;
      }
      const ext = msg as TaskExecutionMessageLike & { authorName?: string | null };
      return Boolean(record.agentName && ext.authorName?.trim() === record.agentName);
    });
  }
  if (candidates.length === 0) return [];
  const sameStep = allStepRecords.filter((item) => item.stepId === record.stepId);
  if (sameStep.length <= 1) return candidates;

  const idx = sameStep.indexOf(record);
  const start = parseTimestamp(record.startedAt);
  const end = parseTimestamp(record.completedAt);
  const nextStart = parseTimestamp(sameStep[idx + 1]?.startedAt);

  const bounded = candidates.filter((msg) => {
    const time = parseTimestamp(msg.createdAt);
    if (!Number.isFinite(time)) return idx === sameStep.length - 1;
    if (Number.isFinite(start) && time < start - 2_000) return false;
    if (Number.isFinite(end) && time > end + 2_000) return false;
    if (!Number.isFinite(end) && Number.isFinite(nextStart) && time >= nextStart - 500) return false;
    return true;
  });

  if (bounded.length > 0) return bounded;
  return idx === sameStep.length - 1 ? candidates : [];
}

function matchCommentsToRecord(record: StepExecutionRecord, allRecords: StepExecutionRecord[], comments: LineCommentLike[]): LineCommentLike[] {
  const attempt = record.attempt ?? 1;
  const knownVisitIds = new Set(allRecords.map((item) => item.visitId).filter((id): id is string => Boolean(id && !id.startsWith('imported:'))));
  const hasRealVisitId = Boolean(record.visitId && !record.visitId.startsWith('imported:'));
  return comments.filter((comment) => {
    if (comment.stepId !== record.stepId) return false;
    if (comment.attempt != null && comment.attempt !== attempt) return false;
    const commentVisitId = comment.executionScope?.stepVisitId;
    if (hasRealVisitId && commentVisitId && knownVisitIds.has(commentVisitId) && commentVisitId !== record.visitId) return false;
    return true;
  });
}

export function orderStationsFromEntry<T extends { id: string; parentId?: string | null; allowedNextStepIds?: string[]; stepKind?: string | null }>(
  stations: T[],
  entryStepId?: string | null,
): T[] {
  const workStations = stations.filter((station) => !station.parentId && station.stepKind !== 'final' && station.stepKind !== 'fail');
  if (workStations.length <= 1) return workStations;

  const byId = new Map(workStations.map((station) => [station.id, station]));
  const inDegree = new Map<string, number>(workStations.map((station) => [station.id, 0]));
  for (const station of workStations) {
    for (const nextId of station.allowedNextStepIds ?? []) {
      if (nextId !== station.id && byId.has(nextId)) {
        inDegree.set(nextId, (inDegree.get(nextId) ?? 0) + 1);
      }
    }
  }

  const ordered: T[] = [];
  const visited = new Set<string>();
  const enqueue = (root: T | undefined) => {
    if (!root || visited.has(root.id)) return;
    const queue: T[] = [root];
    visited.add(root.id);
    while (queue.length > 0) {
      const current = queue.shift()!;
      ordered.push(current);
      for (const nextId of current.allowedNextStepIds ?? []) {
        const next = byId.get(nextId);
        if (next && !visited.has(next.id)) {
          visited.add(next.id);
          queue.push(next);
        }
      }
    }
  };

  if (entryStepId && byId.has(entryStepId)) {
    enqueue(byId.get(entryStepId));
  }
  for (const station of workStations) {
    if ((inDegree.get(station.id) ?? 0) === 0) enqueue(station);
  }
  for (const station of workStations) {
    enqueue(station);
  }
  return ordered;
}

function buildStationOrderMap(definitions: LineStationDefinition[], sortedRecords: StepExecutionRecord[], entryStepId?: string | null): Map<string, number> {
  const order = new Map<string, number>();
  let cursor = 0;
  for (const def of orderStationsFromEntry(definitions, entryStepId)) {
    if (!order.has(def.id)) {
      order.set(def.id, cursor);
      cursor += 1;
    }
  }
  for (const def of definitions) {
    if (def.parentId) continue;
    if (!order.has(def.id)) {
      order.set(def.id, cursor);
      cursor += 1;
    }
  }
  for (const record of sortedRecords) {
    if (record.parentStepId) continue;
    if (!order.has(record.stepId)) {
      order.set(record.stepId, cursor);
      cursor += 1;
    }
  }
  return order;
}

function resolveStationName(stepId: string | null | undefined, definitions: LineStationDefinition[], records: StepExecutionRecord[], fallback: string): string {
  if (!stepId) return fallback;
  const normalized = stepId.trim().toLocaleLowerCase();
  const def = definitions.find((item) => item.id === stepId || item.name.trim().toLocaleLowerCase() === normalized);
  if (def?.stepKind === 'final') return 'Concluído';
  if (def?.stepKind === 'fail') return 'Falha';
  if (def?.name.trim()) return def.name.trim();
  const rec = [...records].reverse().find((item) => item.stepId === stepId || item.stepName?.trim().toLocaleLowerCase() === normalized);
  if (rec?.stepName?.trim()) return rec.stepName.trim();
  return fallback;
}

function resolveAgentForStep(
  stepId: string | null | undefined,
  definitions: LineStationDefinition[],
  records: StepExecutionRecord[],
  fallback?: string | null,
): string | null {
  if (stepId) {
    const def = definitions.find((item) => item.id === stepId);
    if (def?.stepKind === 'final' || def?.stepKind === 'fail') return null;
    if (isMeaningfulAgentName(def?.agentName)) return def.agentName.trim();
    const parallelChildren = definitions.filter((item) => item.parentId === stepId);
    if (parallelChildren.length > 0) {
      const names = parallelChildren.map((child) => child.agentName?.trim()).filter((name): name is string => isMeaningfulAgentName(name));
      if (names.length > 0) return names.join(' + ');
    }
    const rec = [...records].reverse().find((item) => item.stepId === stepId);
    if (isMeaningfulAgentName(rec?.agentName)) return rec.agentName.trim();
    const childRecs = records.filter((item) => item.parentStepId === stepId);
    if (childRecs.length > 0) {
      const names = [...new Set(childRecs.map((item) => item.agentName?.trim()).filter((n): n is string => isMeaningfulAgentName(n)))];
      if (names.length > 0) return names.join(' + ');
    }
  }
  return isMeaningfulAgentName(fallback) ? fallback.trim() : null;
}

function classifyHandoffDirection(
  handoff: SendTaskHandoffItem,
  orderMap: Map<string, number>,
  seenStepIds: Set<string>,
  definitions: LineStationDefinition[],
): 'forward' | 'return' | 'terminal' {
  const targetId = handoff.targetStepId;
  const fromId = handoff.fromStepId;
  const targetDef = targetId ? definitions.find((item) => item.id === targetId) : undefined;
  if (targetDef?.stepKind === 'final' || targetDef?.stepKind === 'fail') return 'terminal';
  if (targetId && seenStepIds.has(targetId)) return 'return';
  if (fromId && targetId) {
    const fromPos = orderMap.get(fromId);
    const targetPos = orderMap.get(targetId);
    if (fromPos !== undefined && targetPos !== undefined && targetPos <= fromPos) return 'return';
  }
  return 'forward';
}

function synthesizeRecordsFromMessages(
  messages: TaskExecutionMessageLike[],
  stationDefinitions: LineStationDefinition[],
  entryStepId?: string | null,
  task?: TaskLike | null,
): StepExecutionRecord[] {
  const assistantMessages = messages.filter((msg) => !msg.role || msg.role === 'assistant');
  if (assistantMessages.length === 0) return [];

  const orderedDefs = orderStationsFromEntry(stationDefinitions, entryStepId);
  const defById = new Map(stationDefinitions.map((def) => [def.id, def]));
  const synthetic: StepExecutionRecord[] = [];
  const attemptByStep = new Map<string, number>();

  let currentGroup: {
    stepId: string;
    stationName: string;
    agentName: string | null;
    parentStepId: string | null;
    messages: TaskExecutionMessageLike[];
  } | null = null;
  let fallbackIndex = 0;

  const flushGroup = (isFinalGroup = false) => {
    if (!currentGroup || currentGroup.messages.length === 0) return;
    const attempt = (attemptByStep.get(currentGroup.stepId) ?? 0) + 1;
    attemptByStep.set(currentGroup.stepId, attempt);
    const first = currentGroup.messages[0]!;
    const last = currentGroup.messages[currentGroup.messages.length - 1]!;
    const lastText = extractMessageText(last);
    synthetic.push({
      stepId: currentGroup.stepId,
      visitId: `imported:${currentGroup.stepId}:${attempt}:${synthetic.length}`,
      parentStepId: currentGroup.parentStepId,
      stepName: currentGroup.stationName,
      agentName: currentGroup.agentName ?? undefined,
      input: '',
      output: lastText,
      status: isFinalGroup ? (task?.status === 'failed' ? 'failed' : task?.status === 'running' ? 'running' : 'completed') : 'completed',
      attempt,
      startedAt: first.createdAt ? new Date(first.createdAt).toISOString() : undefined,
      completedAt: last.createdAt ? new Date(last.createdAt).toISOString() : undefined,
    });
    currentGroup = null;
  };

  for (const msg of assistantMessages) {
    const ext = msg as TaskExecutionMessageLike & { authorName?: string | null };
    const explicitStepId = msg.stepId ?? null;
    const def = (explicitStepId ? defById.get(explicitStepId) : undefined) ?? orderedDefs[Math.min(fallbackIndex, Math.max(0, orderedDefs.length - 1))];
    const stepId = explicitStepId ?? def?.id ?? `station-${fallbackIndex + 1}`;
    const stationName = def?.name ?? ext.authorName?.trim() ?? `Station ${fallbackIndex + 1}`;
    const agentName = ext.authorName?.trim() || def?.agentName || null;
    const parentStepId = def?.parentId ?? null;

    const startsNewGroup =
      !currentGroup ||
      (explicitStepId !== null && currentGroup.stepId !== explicitStepId) ||
      (explicitStepId === null && Boolean(ext.authorName?.trim()) && currentGroup.agentName !== ext.authorName?.trim());

    if (startsNewGroup) {
      flushGroup(false);
      if (!explicitStepId) fallbackIndex += 1;
      currentGroup = {
        stepId,
        stationName,
        agentName,
        parentStepId,
        messages: [msg],
      };
    } else if (currentGroup) {
      currentGroup.messages.push(msg);
    }
  }
  flushGroup(true);

  // If parallel child records were synthesized without their parent container, synthesize the container too.
  const parentIds = [...new Set(synthetic.map((rec) => rec.parentStepId).filter((id): id is string => Boolean(id)))];
  for (const parentId of parentIds) {
    if (synthetic.some((rec) => rec.stepId === parentId && !rec.parentStepId)) continue;
    const parentDef = defById.get(parentId);
    const children = synthetic.filter((rec) => rec.parentStepId === parentId);
    const firstChild = children[0];
    const lastChild = children.at(-1);
    const insertIdx = firstChild ? synthetic.indexOf(firstChild) : synthetic.length;
    synthetic.splice(insertIdx, 0, {
      stepId: parentId,
      visitId: `imported:${parentId}:1`,
      stepName: parentDef?.name ?? 'Parallel Implementation',
      input: '',
      output: '',
      status: children.some((c) => c.status === 'failed') ? 'failed' : children.some((c) => c.status === 'running') ? 'running' : 'completed',
      attempt: 1,
      startedAt: firstChild?.startedAt,
      completedAt: lastChild?.completedAt,
    });
  }

  return synthetic;
}

export function buildLineExecutionModel({
  task,
  records,
  messages,
  comments = [],
  stationDefinitions = [],
  entryStepId = null,
}: {
  task?: TaskLike | null;
  records: StepExecutionRecord[];
  messages: TaskExecutionMessageLike[];
  comments?: LineCommentLike[];
  stationDefinitions?: LineStationDefinition[];
  entryStepId?: string | null;
}): LineExecutionModel {
  const effectiveRecords = records.length > 0 ? records : synthesizeRecordsFromMessages(messages, stationDefinitions, entryStepId, task);
  const sorted = sortStepExecutions(effectiveRecords);
  const orderMap = buildStationOrderMap(stationDefinitions, sorted, entryStepId);
  const handoffs = extractSendTaskHandoffs(messages, sorted, task);

  // Separate top-level stations, parallel branch children, and nested Sub-Line inner stations.
  const childrenByParentKey = new Map<string, StepExecutionRecord[]>();
  const subLineByWrapperKey = new Map<string, StepExecutionRecord[]>();
  const topLevelRecords: StepExecutionRecord[] = [];
  for (const record of sorted) {
    const outerScope = record.invocationPath?.[0];
    if (outerScope) {
      const wrapperKey = outerScope.wrapperVisitId || `${outerScope.wrapperStepId}:${outerScope.wrapperAttempt}`;
      const existing = subLineByWrapperKey.get(wrapperKey) ?? [];
      existing.push(record);
      subLineByWrapperKey.set(wrapperKey, existing);
      continue;
    }
    if (record.parentStepId) {
      const parentKey = `${record.parentStepId}:${record.attempt ?? 1}`;
      const existing = childrenByParentKey.get(parentKey) ?? [];
      existing.push(record);
      childrenByParentKey.set(parentKey, existing);
      continue;
    }
    topLevelRecords.push(record);
  }

  // If Sub-Line inner records exist without an explicit wrapper record, synthesize the wrapper so nesting always renders cleanly.
  for (const [wrapperKey, innerRecords] of subLineByWrapperKey) {
    const scope = innerRecords[0]?.invocationPath?.[0];
    if (!scope) continue;
    const hasWrapper = topLevelRecords.some(
      (rec) => rec.visitId === wrapperKey || (rec.stepId === scope.wrapperStepId && (rec.attempt ?? 1) === scope.wrapperAttempt),
    );
    if (!hasWrapper) {
      topLevelRecords.push({
        stepId: scope.wrapperStepId,
        visitId: wrapperKey,
        stepName: scope.wrapperStepName,
        input: '',
        output: '',
        status: innerRecords.some((r) => r.status === 'failed') ? 'failed' : innerRecords.some((r) => r.status === 'running') ? 'running' : 'completed',
        attempt: scope.wrapperAttempt,
        startedAt: innerRecords[0]?.startedAt,
        completedAt: innerRecords.at(-1)?.completedAt,
      });
    }
  }
  const orderedTopLevel = sortStepExecutions(topLevelRecords);

  const remainingHandoffs = [...handoffs];
  const seenSteps = new Set<string>();
  const visitsByStepId = new Map<string, number>();
  const returnCountByStepId = new Map<string, number>();
  const latestVisitKeyByStepId = new Map<string, string>();
  const latestStatusByStepId = new Map<string, StatusKind>();

  const toHandoffModel = (
    item: SendTaskHandoffItem,
    direction: 'forward' | 'return' | 'terminal',
    returnIdx: number,
    overrideFromStepId?: string | null,
    overrideFromName?: string | null,
    overrideFromAgents?: string | null,
  ): StationHandoffModel => {
    const fromStepId = overrideFromStepId ?? item.fromStepId ?? null;
    const fromStationName =
      overrideFromName?.trim() ||
      resolveStationName(fromStepId, stationDefinitions, sorted, isMeaningfulAgentName(item.fromAgentName) ? item.fromAgentName : 'Station');
    const toStationName = resolveStationName(
      item.targetStepId,
      stationDefinitions,
      sorted,
      direction === 'terminal' ? 'Concluído' : isMeaningfulAgentName(item.toAgentName) ? item.toAgentName : 'Próxima station',
    );
    const fromAgentName = overrideFromAgents ?? resolveAgentForStep(fromStepId, stationDefinitions, sorted, item.fromAgentName);
    const toAgentName = direction === 'terminal' ? null : resolveAgentForStep(item.targetStepId, stationDefinitions, sorted, item.toAgentName);
    return {
      id: item.id,
      fromStepId,
      targetStepId: item.targetStepId ?? null,
      fromStationName,
      toStationName,
      fromAgentName,
      toAgentName,
      direction,
      returnIndex: returnIdx,
      instruction: item.instruction,
      createdAt: item.createdAt,
    };
  };

  const buildVisit = (record: StepExecutionRecord, assignedPass: number, suppressSendTask: boolean, countTopLevel: boolean): StationVisitModel => {
    const priorVisits = visitsByStepId.get(record.stepId) ?? 0;
    const isReturn = priorVisits > 0 || (record.attempt ?? 1) > 1;
    const returnNumber = isReturn ? (returnCountByStepId.get(record.stepId) ?? 0) + 1 : 0;

    if (countTopLevel) {
      visitsByStepId.set(record.stepId, priorVisits + 1);
      if (isReturn) {
        returnCountByStepId.set(record.stepId, returnNumber);
      }
    }

    const matchedMessages = matchMessagesToRecord(record, sorted, messages);
    const parts = resolveStationParts(matchedMessages, suppressSendTask);
    const matchedComments = matchCommentsToRecord(record, sorted, comments);

    const parentKey = `${record.stepId}:${record.attempt ?? 1}`;
    const childRecords = countTopLevel ? (childrenByParentKey.get(parentKey) ?? []) : [];
    const parallelTracks = childRecords.map((child, childIdx) => buildVisit(child, childIdx + 1, true, false));

    // Nested Sub-Line execution under this wrapper station
    const wrapperKeyCandidates = [record.visitId, `${record.stepId}:${record.attempt ?? 1}`].filter((k): k is string => Boolean(k));
    const subLineRecords = countTopLevel ? (wrapperKeyCandidates.map((k) => subLineByWrapperKey.get(k)).find((list) => list && list.length > 0) ?? []) : [];
    let subLine: StationSubLineExecution | null = null;
    if (subLineRecords.length > 0) {
      const scope = subLineRecords[0]!.invocationPath![0]!;
      const innerStepIds = new Set(subLineRecords.map((r) => r.stepId));
      const innerOrderMap = buildStationOrderMap([], subLineRecords, subLineRecords[0]?.stepId);
      const innerSeen = new Set<string>();
      const innerEntries: LineExecutionEntry[] = [];
      let innerPass = 0;

      for (const innerRec of subLineRecords) {
        innerPass += 1;
        // Match internal send_task handoff targeting another inner station of the same Sub-Line
        const innerHandoffIdx = remainingHandoffs.findIndex(
          (item) =>
            item.fromStepId === innerRec.stepId &&
            (item.attempt == null || item.attempt === (innerRec.attempt ?? 1)) &&
            Boolean(item.targetStepId && innerStepIds.has(item.targetStepId)),
        );
        const matchedInnerHandoff = innerHandoffIdx >= 0 ? remainingHandoffs.splice(innerHandoffIdx, 1)[0] : undefined;

        const innerVisit = buildVisit(innerRec, innerPass, true, false);
        innerSeen.add(innerRec.stepId);
        innerEntries.push({ kind: 'station', visit: innerVisit });

        if (matchedInnerHandoff) {
          const dir = classifyHandoffDirection(matchedInnerHandoff, innerOrderMap, innerSeen, stationDefinitions);
          innerEntries.push({
            kind: 'handoff',
            handoff: toHandoffModel(matchedInnerHandoff, dir, dir === 'return' ? 1 : 0),
          });
        }
      }

      subLine = {
        lineName: scope.agencyName,
        wrapperStationName: scope.wrapperStepName,
        wrapperAttempt: scope.wrapperAttempt,
        entries: innerEntries,
        stationCount: innerPass,
      };
    }

    const hasNestedContent = parallelTracks.length > 0 || Boolean(subLine);
    const fallbackOutput = !hasNestedContent && parts.length === 0 && record.output?.trim() ? record.output.trim() : null;
    const latestMsgWithUsage = [...matchedMessages].reverse().find((msg) => msg.usage || msg.generationMetrics);
    const status = mapStepExecutionStatus(record.status);
    const key = record.visitId ? `visit:${record.visitId}` : `visit:${record.stepId}:${record.attempt ?? 1}:${assignedPass}`;
    const invocationScope = record.invocationPath?.at(-1);
    const resolvedAgent = hasNestedContent ? null : record.agentName?.trim() || resolveAgentForStep(record.stepId, stationDefinitions, sorted) || null;

    return {
      key,
      passNumber: assignedPass,
      stepId: record.stepId,
      stationName: record.stepName?.trim() || resolveStationName(record.stepId, stationDefinitions, sorted, record.stepId),
      agentName: resolvedAgent,
      status,
      attempt: record.attempt ?? 1,
      isReturn,
      returnNumber,
      startedAt: record.startedAt,
      completedAt: record.completedAt,
      durationLabel: formatDurationMs(record.startedAt, record.completedAt),
      parts: hasNestedContent ? [] : parts,
      fallbackOutput,
      previewText: hasNestedContent
        ? parallelTracks.length > 0
          ? parallelTracks.map((track) => `${track.stationName}${track.agentName ? ` (${track.agentName})` : ''}`).join(' · ')
          : subLine
            ? `Sub-Line ${subLine.lineName} · ${subLine.stationCount} ${subLine.stationCount === 1 ? 'station' : 'stations'}`
            : null
        : extractPreview(parts, fallbackOutput, record),
      comments: matchedComments,
      usage: latestMsgWithUsage?.usage ?? null,
      generationMetrics: latestMsgWithUsage?.generationMetrics,
      parallelTracks,
      subLine,
      subLineMeta:
        !countTopLevel && invocationScope
          ? {
              lineName: invocationScope.agencyName,
              wrapperStationName: invocationScope.wrapperStepName,
              wrapperAttempt: invocationScope.wrapperAttempt,
            }
          : null,
    };
  };

  const entries: LineExecutionEntry[] = [];
  let passNumber = 0;
  let totalReturns = 0;
  let activeVisitKey: string | null = null;
  let activeStationName: string | null = null;
  let lastCompletedVisitKey: string | null = null;

  for (let idx = 0; idx < orderedTopLevel.length; idx += 1) {
    const record = orderedTopLevel[idx]!;
    passNumber += 1;

    const parentKey = `${record.stepId}:${record.attempt ?? 1}`;
    const parallelChildStepIds = new Set((childrenByParentKey.get(parentKey) ?? []).map((child) => child.stepId));
    const wrapperKeyCandidates = [record.visitId, `${record.stepId}:${record.attempt ?? 1}`].filter((k): k is string => Boolean(k));
    const subLineRecords = wrapperKeyCandidates.map((k) => subLineByWrapperKey.get(k)).find((list) => list && list.length > 0) ?? [];
    const subLineInnerStepIds = new Set(subLineRecords.map((r) => r.stepId));

    // Build the station visit first so nested sub-line internal handoffs are consumed inside subLine.entries.
    const visit = buildVisit(record, passNumber, true, true);
    if (visit.isReturn) totalReturns += 1;

    seenSteps.add(record.stepId);
    latestVisitKeyByStepId.set(record.stepId, visit.key);
    latestStatusByStepId.set(record.stepId, visit.status);

    if (visit.status === 'running' || visit.status === 'waiting_human') {
      activeVisitKey = visit.key;
      activeStationName = visit.stationName;
    } else if (visit.status === 'done') {
      lastCompletedVisitKey = visit.key;
    }

    entries.push({ kind: 'station', visit });

    // Match the outgoing send_task handoff from this station (or from its parallel children / sub-line exit)
    const nextRecord = orderedTopLevel[idx + 1];
    let handoffIdx = remainingHandoffs.findIndex((item) => {
      if (item.fromStepId === record.stepId && (item.attempt == null || item.attempt === (record.attempt ?? 1))) return true;
      if (parallelChildStepIds.size > 0 && item.fromStepId && parallelChildStepIds.has(item.fromStepId)) {
        return !item.targetStepId || !parallelChildStepIds.has(item.targetStepId);
      }
      if (subLineInnerStepIds.size > 0 && item.fromStepId && subLineInnerStepIds.has(item.fromStepId)) {
        return !item.targetStepId || !subLineInnerStepIds.has(item.targetStepId);
      }
      return false;
    });

    // Fallback: match an orphan handoff pointing directly to the next top-level station or terminal
    if (handoffIdx < 0 && remainingHandoffs.length > 0) {
      handoffIdx = remainingHandoffs.findIndex((item) => {
        if (item.fromStepId) return false;
        if (nextRecord && item.targetStepId === nextRecord.stepId) return true;
        if (!nextRecord && item.targetStepId) {
          const targetDef = stationDefinitions.find((def) => def.id === item.targetStepId);
          return targetDef?.stepKind === 'final' || targetDef?.stepKind === 'fail';
        }
        return false;
      });
    }

    const matchedHandoff = handoffIdx >= 0 ? remainingHandoffs.splice(handoffIdx, 1)[0] : undefined;
    if (matchedHandoff) {
      if (!record.observations && !record.validation?.feedback && !visit.parallelTracks.length && !visit.subLine) {
        const handoffPreview = extractPreview(visit.parts, visit.fallbackOutput, record, matchedHandoff.instruction);
        if (handoffPreview) visit.previewText = handoffPreview;
      }
      const direction = classifyHandoffDirection(matchedHandoff, orderMap, seenSteps, stationDefinitions);
      const returnIdx = direction === 'return' ? (returnCountByStepId.get(matchedHandoff.targetStepId ?? '') ?? 0) + 1 : 0;
      const parallelAgents =
        visit.parallelTracks.length > 0
          ? visit.parallelTracks
              .map((t) => t.agentName)
              .filter((name): name is string => Boolean(name))
              .join(' + ')
          : null;
      const fromAgents = parallelAgents || (visit.subLine ? visit.subLine.lineName : visit.agentName);
      entries.push({
        kind: 'handoff',
        handoff: toHandoffModel(matchedHandoff, direction, returnIdx, record.stepId, visit.stationName, fromAgents),
      });
    }
  }

  // Append any truly unmatched leftover handoffs at the end so none are silently dropped
  for (const leftover of remainingHandoffs) {
    const direction = classifyHandoffDirection(leftover, orderMap, seenSteps, stationDefinitions);
    entries.push({
      kind: 'handoff',
      handoff: toHandoffModel(leftover, direction, direction === 'return' ? 1 : 0),
    });
  }

  // Build compact progress strip from topologically ordered work definitions (or discovered top-level stations)
  const orderedWorkDefs = orderStationsFromEntry(stationDefinitions, entryStepId);
  const visibleDefs: LineStationDefinition[] =
    orderedWorkDefs.length > 0
      ? orderedWorkDefs
      : [...orderMap.keys()].map((id) => ({
          id,
          name: resolveStationName(id, stationDefinitions, sorted, id),
          agentName: sorted.find((r) => r.stepId === id)?.agentName ?? null,
        }));

  const completedSet = new Set(task?.completedStepIds ?? []);
  const summaryTaskCompleted = task?.status === 'completed' && orderedTopLevel.length === 0;
  const progress: LineStationProgressItem[] = visibleDefs.map((def, idx) => {
    const status: StatusKind =
      latestStatusByStepId.get(def.id) ??
      (completedSet.has(def.id) || summaryTaskCompleted
        ? 'done'
        : task?.stepId === def.id && task.status === 'waiting_human'
          ? 'waiting_human'
          : task?.stepId === def.id && task.status === 'running'
            ? 'running'
            : 'queued');
    return {
      id: def.id,
      index: idx + 1,
      name: def.name,
      agentName: def.agentName ?? null,
      status,
      visitsCount: visitsByStepId.get(def.id) ?? 0,
      returnCount: returnCountByStepId.get(def.id) ?? 0,
      latestVisitKey: latestVisitKeyByStepId.get(def.id) ?? null,
    };
  });

  return {
    progress,
    entries,
    totalPasses: passNumber,
    totalReturns,
    activeStationName,
    activeVisitKey,
    lastCompletedVisitKey,
  };
}
