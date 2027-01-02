import type { StatusKind } from '@/client/lilka/components/molecules/StatusChip';
import { boundTaskCacheRows } from '@/client/lilka/features/task-workflow/hooks/task-cache-presentation';
import { buildSpawnedTaskGroups } from '@/client/lilka/features/task-workflow/utils/spawnedTaskGroups';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import type { StepResponse } from '@/server/lilka/steps/inbound/dtos/steps.dto';
import { buildStepsById, getFlowVisibleSteps, isFlowCollapsedParallelChild } from './agency-flow-visibility';
import type { RunColumnData, StepExecutionCardData } from './RunColumn';

/** Default task limit used by agency kanban queries and cache updates. Keep in sync across all setData/useQuery calls. */
export const AGENCY_KANBAN_TASK_LIMIT = 50;

/** Maximum tasks rendered per workflow step on the agency board. */
export const AGENCY_KANBAN_STEP_TASK_LIMIT = 3;

export type TaskStatus = 'pending' | 'running' | 'waiting_human' | 'completed' | 'failed' | 'cancelled';
export type StepExecutionStatus = 'running' | 'waiting_human' | 'completed' | 'failed' | 'skipped';
export type ValidationStatus = 'pending' | 'approved' | 'changes_requested';

export interface PendingHumanGateDestinationLike {
  id: string;
  name: string;
  description?: string | null;
  stepKind: string;
  agentName?: string | null;
  isReturn: boolean;
  isTerminal: boolean;
}

export interface PendingHumanGateHandoffLike {
  fromStepId?: string | null;
  fromStationName?: string | null;
  instruction: string;
  observations?: string | null;
  artifacts?: string[] | null;
  verification?: string | null;
  rawInput: string;
}

export interface PendingHumanGateLike {
  stepId: string;
  stepName: string;
  stepDescription?: string | null;
  visitId: string;
  attempt: number;
  agencyId: string;
  completionMode: string;
  allowedNextStepIds: string[];
  finalStepId: string | null;
  failStepId: string | null;
  destinations: PendingHumanGateDestinationLike[];
  receivedHandoff: PendingHumanGateHandoffLike;
  suggestedWalkthrough?: string | null;
  pausedAt: string;
}

export interface StepExecutionRecord {
  visitId?: string;
  agencyId?: string | null;
  invocationPath?: Array<{
    agencyId: string;
    agencyName: string;
    wrapperStepId: string;
    wrapperStepName: string;
    wrapperVisitId: string;
    wrapperAttempt: number;
  }>;
  stepId: string;
  stepName: string;
  parentStepId?: string | null;
  agentId?: string | null;
  agentName?: string | null;
  input: string;
  output?: string | null;
  observations?: string | null;
  artifacts?: string[] | null;
  verification?: string | null;
  status: StepExecutionStatus;
  attempt?: number;
  startedAt?: string;
  completedAt?: string;
  validation?: {
    status: ValidationStatus;
    feedback?: string;
    updatedAt?: string;
  };
}

export interface AgentIdentitySnapshot {
  stepId: string;
  agentId: string | null;
  agentName: string | null;
}

export interface TaskLike {
  presentation?: { detailAvailable: boolean; originalBytes: number; taskId: string };
  id: string;
  title?: string | null;
  status: TaskStatus;
  executionVenue?: 'cloud' | null;
  input: string | null;
  attachments?: Array<{ path: string; mimeType?: string }> | null;
  output?: string | null;
  terminalOutcome?: Record<string, unknown> | null;
  agencyId?: string | null;
  projectId?: string | null;
  debugTraceId?: string | null;
  stepId?: string | null;
  startStepId?: string | null;
  targetStepId?: string | null;
  completedStepIds?: string[] | null | undefined;
  stepExecutions?: StepExecutionRecord[] | null | undefined;
  agentVersions?: AgentIdentitySnapshot[] | null | undefined;
  pendingHumanGate?: PendingHumanGateLike | null | undefined;
  useWorktree?: boolean;
  worktreeBaseBranch?: string | null;
  worktreeBranch?: string | null;
  worktreeHeadSha?: string | null;
  worktreePersistedAt?: string | Date | null;
  dependsOnTaskId?: string | null;
  spawnedByTaskId?: string | null;
  createdAt: string | Date;
  updatedAt?: string | Date;
  archivedAt?: string | Date | null;
}

export function mapTaskStatus(status: TaskStatus): StatusKind {
  if (status === 'pending') return 'queued';
  if (status === 'running') return 'running';
  if (status === 'waiting_human') return 'waiting_human';
  if (status === 'completed') return 'done';
  if (status === 'cancelled') return 'cancelled';
  return 'error';
}

export function toShortId(taskId: string): string {
  return `t_${taskId.slice(0, 6)}`;
}

export function toStartedLabel(createdAt: Date | string): string {
  const date = typeof createdAt === 'string' ? new Date(createdAt) : createdAt;
  const diffMs = Date.now() - date.getTime();
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) return uiText('components.just.now.1defc1');
  if (minutes < 60) return uiText('console.min.ago.1cf63b', { value0: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return uiText('console.h.ago.ba7af6', { value0: hours });
  const days = Math.floor(hours / 24);
  return uiText('console.d.ago.92cb95', { value0: days });
}

export function taskLabel(task: TaskLike, agencyName: string): string {
  const title = task.title?.trim();
  if (title) return title.length > 58 ? `${title.slice(0, 55)}...` : title;
  const input = task.input?.trim();
  if (!input) return agencyName;
  return input.length > 58 ? `${input.slice(0, 55)}...` : input;
}

export function latestRecordForStep(task: TaskLike, stepId: string): StepExecutionRecord | undefined {
  return [...(task.stepExecutions ?? [])].reverse().find((item) => item.stepId === stepId);
}

export function mapStepExecutionStatus(status: StepExecutionStatus): StatusKind {
  if (status === 'completed') return 'done';
  if (status === 'running') return 'running';
  if (status === 'waiting_human') return 'waiting_human';
  if (status === 'failed') return 'error';
  return 'skipped';
}

export function sortStepExecutions(records: StepExecutionRecord[]): StepExecutionRecord[] {
  // Records are stored in insertion order (chronological by execution).
  // Only re-sort if timestamps are present and meaningful; otherwise preserve original order.
  const indexed = records.map((record, idx) => ({ record, idx }));
  return indexed
    .sort((left, right) => {
      const leftTime = new Date(left.record.startedAt ?? left.record.completedAt ?? '').getTime();
      const rightTime = new Date(right.record.startedAt ?? right.record.completedAt ?? '').getTime();
      if (Number.isFinite(leftTime) && Number.isFinite(rightTime) && leftTime !== rightTime) return leftTime - rightTime;
      // Fallback: preserve original array order (insertion order = execution order)
      return left.idx - right.idx;
    })
    .map(({ record }) => record);
}

export interface StepExecutionVisit {
  visitId?: string;
  ambiguousLegacyVisit: boolean;
  stepId: string;
  stepName: string;
  attempts: StepExecutionRecord[];
}

/** Groups only records carrying the same explicit visit identity. Legacy adjacency is ambiguous. */
export function groupStepExecutionVisits(records: StepExecutionRecord[]): StepExecutionVisit[] {
  const visits: StepExecutionVisit[] = [];
  for (const record of sortStepExecutions(records)) {
    const current = visits.at(-1);
    if (record.visitId && current?.visitId === record.visitId && current.stepId === record.stepId) {
      current.attempts.push(record);
      continue;
    }
    visits.push({
      visitId: record.visitId,
      stepId: record.stepId,
      stepName: record.stepName,
      attempts: [record],
      ambiguousLegacyVisit: !record.visitId,
    });
  }
  return visits;
}

export interface TaskExecutionMessageLike {
  usage?: Record<string, unknown> | null;
  generationMetrics?: unknown;
  id?: string;
  role?: string;
  stepId?: string | null;
  output?: string | null;
  input?: string | null;
  content?: unknown;
  streamParts?: unknown[] | null;
  createdAt?: string | Date;
}

export function extractMessageText(message: TaskExecutionMessageLike): string | null {
  if (typeof message.output === 'string' && message.output.trim()) return message.output;
  if (typeof message.input === 'string' && message.input.trim()) return message.input;
  if (typeof message.content === 'string' && message.content.trim()) return message.content;
  if (Array.isArray(message.streamParts)) {
    const chunks: string[] = [];
    for (const part of message.streamParts) {
      if (!part || typeof part !== 'object') continue;
      const record = part as Record<string, unknown>;
      if (record.type === 'text-delta' && typeof record.text === 'string') chunks.push(record.text);
      if (record.type === 'text' && typeof record.text === 'string') chunks.push(record.text);
    }
    const joined = chunks.join('');
    if (joined.trim()) return joined;
  }
  return null;
}

export function enrichStepRecordsWithMessages(records: StepExecutionRecord[], messages: TaskExecutionMessageLike[]): StepExecutionRecord[] {
  if (messages.length === 0) return records;

  return records.map((record) => {
    if (record.output?.trim()) return record;
    const match = [...messages].reverse().find((message) => message.stepId === record.stepId && extractMessageText(message));
    const text = match ? extractMessageText(match) : null;
    return text ? { ...record, output: text } : record;
  });
}

export function findAgencyConversationByTaskId<T extends { kind: string; linkedTaskId?: string | null }>(conversations: T[], taskId: string): T | null {
  return conversations.find((conversation) => conversation.kind === 'agency' && conversation.linkedTaskId === taskId) ?? null;
}

export function resolveLinkedTaskForConversation(
  conversation: { linkedTaskId?: string | null; title?: string; createdAt?: string | Date },
  tasks: TaskLike[],
  agencyName: string,
): TaskLike | null {
  if (conversation.linkedTaskId) {
    const linked = tasks.find((task) => task.id === conversation.linkedTaskId);
    if (linked) return linked;
    return { id: conversation.linkedTaskId, status: 'pending', input: null, createdAt: new Date().toISOString() };
  }

  const title = conversation.title?.trim();
  if (title) {
    const byTitle = tasks.find((task) => taskLabel(task, agencyName) === title);
    if (byTitle) return byTitle;

    const titlePrefix = title.endsWith('...') ? title.slice(0, -3) : title;
    const byInputPrefix = tasks.find((task) => {
      const input = task.input?.trim();
      if (!input) return false;
      return input.startsWith(titlePrefix) || title.startsWith(input.slice(0, Math.min(input.length, title.length)));
    });
    if (byInputPrefix) return byInputPrefix;
  }

  const conversationTime = conversation.createdAt ? new Date(conversation.createdAt).getTime() : Number.NaN;
  const sorted = [...tasks].sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime());

  if (Number.isFinite(conversationTime)) {
    const nearMatch = sorted.find((task) => {
      const taskTime = new Date(task.createdAt).getTime();
      return Math.abs(taskTime - conversationTime) < 5 * 60 * 1000;
    });
    if (nearMatch) return nearMatch;
  }

  return sorted[0] ?? null;
}

export function displayTaskLabel(task: TaskLike, agencyName: string, conversationTitle?: string | null): string {
  const label = taskLabel(task, agencyName);
  const fallbackTitle = conversationTitle?.trim();
  if (fallbackTitle && (label === agencyName || !task.input?.trim())) return fallbackTitle;
  return label;
}

export function resolveTaskErrorMessage(task: TaskLike, fallback?: string | null, agentMap?: Map<string, Pick<AgentResponse, 'id' | 'name'>>): string {
  const failedRecord = [...(task.stepExecutions ?? [])].reverse().find((record) => record.status === 'failed');
  const raw = failedRecord?.output ?? task.output ?? fallback ?? uiText('console.the.task.failed.during.execution.6db32a');
  return humanizeAgentErrorMessage(raw, agentMap);
}

export function humanizeAgentErrorMessage(raw: string, agentMap?: Map<string, Pick<AgentResponse, 'id' | 'name'>>): string {
  const noModelMatch = raw.match(/Agent ([0-9a-f-]{36}) has no model configured/i);
  if (noModelMatch) {
    const agentName = agentMap?.get(noModelMatch[1])?.name ?? failedRecordAgentName(raw);
    if (agentName) {
      return uiText('console.agent.has.no.model.configured.open.its.project.dd6188', { value0: agentName });
    }
    return uiText('console.an.agent.in.this.agency.has.no.model.configured.daebf1');
  }

  const genericAgentMatch = raw.match(/Agent ([0-9a-f-]{36})/i);
  if (genericAgentMatch && agentMap?.has(genericAgentMatch[1])) {
    const agentName = agentMap.get(genericAgentMatch[1])?.name;
    if (agentName) return raw.replace(genericAgentMatch[0], uiText('console.agent.aa0d33', { value0: agentName }));
  }

  return raw;
}

function failedRecordAgentName(raw: string): string | null {
  const quotedMatch = raw.match(/Step "([^"]+)"/);
  return quotedMatch?.[1] ?? null;
}

export function resolveAgencyFlowActiveIdx(task: TaskLike | null, steps: StepResponse[]): number {
  if (!task || steps.length === 0) return -1;

  const executableSteps = getFlowVisibleSteps(steps).filter((step) => step.stepKind !== 'final' && step.name !== 'Finalizado');
  if (executableSteps.length === 0) return -1;
  if (task.status === 'completed') return executableSteps.length;

  const currentStepId = pickTaskColumnStepId(task, steps);
  if (!currentStepId) return -1;

  const idx = executableSteps.findIndex((step) => step.id === currentStepId);
  if (idx < 0) return -1;
  if (task.status === 'failed' || task.status === 'cancelled') return idx;

  const record = latestRecordForStep(task, currentStepId);
  if (record?.status === 'completed') return Math.min(idx + 1, executableSteps.length);
  return idx;
}

export function isStepCurrentForTask(task: TaskLike, stepId: string, steps: StepResponse[]): boolean {
  return pickTaskColumnStepId(task, steps) === stepId;
}

export function buildCardForStep(
  task: TaskLike,
  step: StepResponse,
  agent: AgentResponse | undefined,
  agencyName: string,
  allSteps?: StepResponse[],
): StepExecutionCardData {
  const record = latestRecordForStep(task, step.id);
  const agentVersion = task.agentVersions?.find((item) => item.stepId === step.id);
  let status = record ? mapStepExecutionStatus(record.status) : 'queued';
  const currentStepId = allSteps ? pickTaskColumnStepId(task, allSteps) : (task.stepId ?? task.startStepId ?? null);
  const isCurrentStep = currentStepId === step.id;
  if (!record && (task.status === 'failed' || task.status === 'cancelled') && isCurrentStep) {
    status = task.status === 'cancelled' ? 'cancelled' : 'error';
  }
  if (record?.status === 'completed' && isTaskLiveStatus(task.status)) {
    const hasLaterActivity = (task.stepExecutions ?? []).some((item) => {
      if (item.stepId === step.id) return false;
      if (item.status === 'running' || item.status === 'failed') return true;
      const itemStarted = Date.parse(item.startedAt ?? item.completedAt ?? '');
      const recordCompleted = Date.parse(record.completedAt ?? record.startedAt ?? '');
      return Number.isFinite(itemStarted) && Number.isFinite(recordCompleted) && itemStarted > recordCompleted;
    });
    if (!hasLaterActivity) status = 'running';
  }
  const output = record?.output ?? (isCurrentStep ? (task.output ?? null) : task.stepId === step.id ? (task.output ?? null) : null);
  const validationStatus = record?.validation?.status ?? 'pending';

  if (task.status === 'completed' && isCurrentStep) {
    status = 'done';
  }

  return {
    key: `${task.id}:${step.id}`,
    taskId: task.id,
    stepId: step.id,
    attempt: record?.attempt ?? null,
    stepName: step.name,
    taskLabel: taskLabel(task, agencyName),
    presentationDeferred: Boolean(task.presentation?.detailAvailable),
    shortId: toShortId(task.id),
    startedLabel: toStartedLabel(task.createdAt),
    status,
    input: record?.input ?? task.input ?? null,
    output,
    error: status === 'error' ? (output ?? uiText('console.run.error.d1f9c6')) : null,
    agentName: record?.agentName ?? agentVersion?.agentName ?? agent?.name ?? null,
    agentId: record?.agentId ?? agentVersion?.agentId ?? step.agentId ?? null,
    validationStatus,
    executionVenue: task.executionVenue === 'cloud' ? 'cloud' : null,
  };
}

export function isTaskLiveStatus(status: TaskStatus | string | null | undefined): boolean {
  return status === 'running' || status === 'pending';
}

function buildParallelChildToParentMap(steps: StepResponse[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const step of steps) {
    for (const child of step.parallelChildren ?? []) {
      map.set(child.id, step.id);
    }
  }
  return map;
}

function resolveKanbanColumnStepId(
  stepId: string,
  stepIds: Set<string>,
  parallelChildToParent: Map<string, string>,
  stepsById: Map<string, StepResponse>,
  parentStepId?: string | null,
): string | null {
  if (isFlowCollapsedParallelChild(stepId, stepsById)) {
    const parentId = parallelChildToParent.get(stepId) ?? parentStepId ?? stepsById.get(stepId)?.parentId ?? null;
    if (parentId && stepIds.has(parentId)) return parentId;
  }
  if (stepIds.has(stepId)) return stepId;
  if (parentStepId && stepIds.has(parentStepId)) return parentStepId;
  const parallelParentId = parallelChildToParent.get(stepId);
  if (parallelParentId && stepIds.has(parallelParentId)) return parallelParentId;
  return null;
}

function resolveOrVisibleStepId(
  stepId: string,
  stepsById: Map<string, StepResponse>,
  resolveColumnStepId: (stepId: string, parentStepId?: string | null) => string | null,
  parentStepId?: string | null,
): string | null {
  const resolved = resolveColumnStepId(stepId, parentStepId);
  if (resolved) return resolved;
  if (isFlowCollapsedParallelChild(stepId, stepsById)) return null;
  return stepId;
}

function hasActiveParallelChildExecution(task: TaskLike, parentStepId: string): boolean {
  return (task.stepExecutions ?? []).some((record) => record.parentStepId === parentStepId && (record.status === 'running' || record.status === 'failed'));
}

export function pickTaskColumnStepId(task: TaskLike, steps: StepResponse[], viewAgencyId?: string): string | null {
  if (steps.length === 0) return null;
  const stepIds = new Set(steps.map((step) => step.id));
  const stepsById = buildStepsById(steps);
  const parallelChildToParent = buildParallelChildToParentMap(steps);
  const resolveColumnStepId = (stepId: string, parentStepId?: string | null) =>
    resolveKanbanColumnStepId(stepId, stepIds, parallelChildToParent, stepsById, parentStepId);
  const placementForStep = (stepId: string, parentStepId?: string | null) => resolveOrVisibleStepId(stepId, stepsById, resolveColumnStepId, parentStepId);
  const visibleSteps = getFlowVisibleSteps(steps);
  const scopedAgencyId = viewAgencyId ?? task.agencyId ?? undefined;
  const records = executionRecordsForView(task, scopedAgencyId);

  if (scopedAgencyId && scopedAgencyId === task.agencyId) {
    const activeDelegated = [...records].reverse().find((record) => record.status === 'running' && (record.invocationPath?.length ?? 0) > 0);
    if (activeDelegated?.invocationPath?.length) {
      const wrapperStepId = activeDelegated.invocationPath.at(-1)?.wrapperStepId;
      if (wrapperStepId && stepIds.has(wrapperStepId)) return wrapperStepId;
    }
  }

  // Terminal tasks go to their respective terminal columns
  if (task.status === 'completed') {
    const finalStep = steps.find((s) => s.stepKind === 'final' || s.name === 'Finalizado');
    if (finalStep && stepIds.has(finalStep.id)) return finalStep.id;
  }
  if (task.status === 'failed') {
    const failStep = steps.find((s) => s.stepKind === 'fail' || s.name === 'Falha');
    if (failStep && stepIds.has(failStep.id)) return failStep.id;
  }
  if (task.status === 'cancelled') {
    const failStep = steps.find((s) => s.stepKind === 'fail' || s.name === 'Falha');
    if (failStep && stepIds.has(failStep.id)) return failStep.id;
  }

  if (records.length === 0) {
    if (task.stepId) {
      const resolved = resolveColumnStepId(task.stepId);
      if (resolved) return resolved;
    }
    if (task.startStepId) {
      const resolved = resolveColumnStepId(task.startStepId);
      if (resolved) return resolved;
    }
    if (task.targetStepId) {
      const resolved = resolveColumnStepId(task.targetStepId);
      if (resolved) return resolved;
    }
  }

  const lastFailed = [...records].reverse().find((record) => record.status === 'failed');
  if (lastFailed) {
    const columnId = resolveColumnStepId(lastFailed.stepId, lastFailed.parentStepId);
    if (columnId) return columnId;
  }

  const lastRunning = [...records].reverse().find((record) => record.status === 'running');
  if (lastRunning) {
    const columnId = resolveColumnStepId(lastRunning.stepId, lastRunning.parentStepId);
    if (columnId) return columnId;
  }

  if (isTaskLiveStatus(task.status)) {
    for (const step of visibleSteps) {
      const record = latestRecordForStep(task, step.id);
      if (record?.status === 'running' || record?.status === 'failed') {
        const placement = placementForStep(step.id, record.parentStepId);
        if (placement) return placement;
      }
      if ((step.parallelChildren?.length ?? 0) > 0 && hasActiveParallelChildExecution(task, step.id)) return step.id;
    }

    const nextPending = visibleSteps.find((step) => {
      const record = latestRecordForStep(task, step.id);
      return !record || (record.status !== 'completed' && record.status !== 'skipped');
    });
    if (nextPending && !latestRecordForStep(task, nextPending.id)) {
      const placement = placementForStep(nextPending.id);
      if (placement) return placement;
    }
  }

  // Persisted stepId is the authoritative cursor for live tasks once execution has
  // started. Prefer it over completed wrapper/sub-agency records that would
  // otherwise pin the card on an earlier column via the reverse scan below.
  if (isTaskLiveStatus(task.status) && task.stepId) {
    const resolved = resolveColumnStepId(task.stepId);
    if (resolved) return resolved;
  }

  for (let index = records.length - 1; index >= 0; index -= 1) {
    const columnId = resolveColumnStepId(records[index].stepId, records[index].parentStepId);
    if (columnId) return columnId;
  }

  const completed = new Set(task.completedStepIds ?? []);
  for (let index = visibleSteps.length - 1; index >= 0; index -= 1) {
    if (completed.has(visibleSteps[index].id)) {
      const placement = placementForStep(visibleSteps[index].id);
      if (placement) return placement;
    }
  }

  if (task.status === 'completed' && records.length === 0) return null;
  if (task.status === 'completed') return visibleSteps.at(-1)?.id ?? null;
  return visibleSteps[0]?.id ?? null;
}

function executionRecordsForView(task: TaskLike, viewAgencyId?: string): StepExecutionRecord[] {
  const records = task.stepExecutions ?? [];
  const agencyView = viewAgencyId ?? task.agencyId ?? null;
  if (!agencyView || !task.agencyId || agencyView === task.agencyId) return records;
  return records.filter((record) => record.agencyId === agencyView || record.invocationPath?.some((scope) => scope.agencyId === agencyView));
}

export function upsertTaskCache(utils: ReturnType<typeof trpc.useUtils>, agencyId: string, task: TaskLike): void {
  utils.taskRouter.queryTasksByAgencyMetadata.setData({ agencyId, limit: AGENCY_KANBAN_TASK_LIMIT }, (old) => {
    const current = ((old ?? []) as unknown as TaskLike[]).filter((item) => item.id !== task.id);
    return boundTaskCacheRows([task, ...current].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())) as never;
  });
}

function buildGroupedExecutionCard(
  card: StepExecutionCardData,
  _task: TaskLike,
  step: StepResponse,
  agencyName: string,
  steps: StepResponse[],
  spawnedMembers: TaskLike[],
  agentMap: Map<string, AgentResponse>,
  viewAgencyId?: string,
): StepExecutionCardData {
  const groupMembers = spawnedMembers.map((member) => {
    const memberStepId = pickTaskColumnStepId(member, steps, viewAgencyId);
    const memberStep = steps.find((item) => item.id === memberStepId) ?? step;
    const memberAgent = memberStep.agentId ? agentMap.get(memberStep.agentId) : undefined;
    const memberCard = buildCardForStep(member, memberStep, memberAgent, agencyName, steps);
    return {
      key: memberCard.key,
      taskId: memberCard.taskId,
      stepId: memberCard.stepId,
      taskLabel: memberCard.taskLabel,
      shortId: memberCard.shortId,
      status: memberCard.status,
      stepName: memberCard.stepName,
    };
  });

  return {
    ...card,
    groupMembers,
  };
}

export function buildColumns(
  tasks: TaskLike[],
  steps: StepResponse[],
  agentMap: Map<string, AgentResponse>,
  agencyName: string,
  viewAgencyId?: string,
): RunColumnData[] {
  // Cancelled runs are terminal outcomes and belong in the system-managed
  // failure step alongside failed runs. Hiding them makes the operational
  // graph lose the task's final position.
  const sortedTasks = [...tasks].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const spawnedGroups = buildSpawnedTaskGroups(sortedTasks);
  const groupedChildTaskIds = new Set<string>([...spawnedGroups.values()].flatMap((members) => members.map((member) => member.id)));

  // Pre-compute which step each task belongs to — avoids calling
  // pickTaskColumnStepId once per task per step (O(T×S²) → O(T×S + S)).
  const taskStepMap = new Map<string, string | null>();
  for (const task of sortedTasks) {
    if (groupedChildTaskIds.has(task.id)) continue;
    taskStepMap.set(task.id, pickTaskColumnStepId(task, steps, viewAgencyId));
  }

  const workflowColumns = getFlowVisibleSteps(steps).map((step) => {
    const agent = step.agentId ? agentMap.get(step.agentId) : undefined;
    return {
      stepId: step.id,
      stepName: step.name,
      agentName: agent?.name ?? null,
      agentId: step.agentId ?? null,
      agentDescription: agent?.description ?? null,
      executions: sortedTasks
        .filter((task) => !groupedChildTaskIds.has(task.id) && taskStepMap.get(task.id) === step.id)
        .map((task) => {
          const spawnedMembers = spawnedGroups.get(task.id) ?? [];
          const card = buildCardForStep(task, step, agent, agencyName, steps);
          if (spawnedMembers.length === 0) return card;
          return buildGroupedExecutionCard(card, task, step, agencyName, steps, spawnedMembers, agentMap, viewAgencyId);
        }),
    };
  });

  if (steps.length === 0) return [];

  return workflowColumns;
}

export function computeMetrics(tasks: TaskLike[]): { running: number; done: number; errored: number } {
  return {
    running: tasks.filter((task) => task.status === 'running').length,
    done: tasks.filter((task) => task.status === 'completed').length,
    errored: tasks.filter((task) => task.status === 'failed').length,
  };
}
