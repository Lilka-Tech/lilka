import { Injectable, Optional } from '@nestjs/common';
import type { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgencyRepository } from '@/server/lilka/agencies/domain/repositories/agency.repository';
import type { TaskCommentEvidence } from '@/server/lilka/task-comments/domain/entities/task-comment.entity';
import { TaskCommentService } from '@/server/lilka/task-comments/domain/services/task-comment.service';
import type { TaskExecutionEvent } from '@/server/lilka/tasks/domain/dtos/task-execution.dto';
import type { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { TaskRepository } from '@/server/lilka/tasks/domain/repositories/task.repository';
import { TaskAbortRegistryService } from '@/server/lilka/tasks/domain/services/task-abort-registry.service';
import { TaskLiveEventService } from '@/server/lilka/tasks/domain/services/task-live-event.service';
import type { StepExecutionRecord } from '@/server/lilka/tasks/domain/types/task.types';
import { CancelTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/cancel-task.use-case';
import { CreateTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/create-task.use-case';
import { ExecuteTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/execute-task.use-case';
import type { QualityGateBypass } from '@/server/lilka/tasks/domain/use-cases/types';
import type { UUID } from '@/server/shared/types/uuid';
import { WorkspaceToolsMappers } from '../../outbound/tools/workspace-mappers';

type ToolScope = {
  projectId: string | null;
  agentId?: string | null;
  conversationId?: string | null;
  taskId?: string | null;
  activeModel?: { id?: string } | null;
};

const TERMINAL = new Set<string>(['completed', 'failed', 'cancelled']);
const WAIT_SETTLE_STATES = new Set<string>(['completed', 'failed', 'cancelled', 'waiting_human']);
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BYPASS_LINE_PATTERN = /^-\s+(.+?):\s+falhou\s+(\d+)\/(\d+)\s+tentativa\(s\)\s+e\s+foi\s+liberado\s+por\s+bypass\.\s+Feedback\s+final:\s*(.*)$/i;
const OUTCOME_PREFIX_PATTERN = /^\[(?:cancelado|concluído|falha|cancelled|completed|done|failed)\]\s*/i;
const FENCED_JSON_PATTERN = /```(?:json|JSON)?\s*\r?\n([\s\S]*?)```/g;
const CANCEL_SETTLE_MS = 5_000;
const PROGRESS_DRAIN_MS = 50;
const DEFAULT_COMMENTS_LIMIT = 20;
const STEP_SUMMARY_MAX_CHARS = 600;
const LINE_RUN_STEP_SUMMARY_MAX_CHARS = 320;
const LINE_RUN_VALIDATION_FEEDBACK_MAX_CHARS = 400;
const LINE_RUN_WALKTHROUGH_MAX_CHARS = 6_000;
const LINE_RUN_OUTPUT_MAX_CHARS = 1_200;
const WALKTHROUGH_HIGHLIGHT_MAX_CHARS = 240;
const TERMINAL_STEP_NAMES = new Set(['finalizado', 'completed', 'falha', 'failed']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function firstNonEmptyString(...values: unknown[]): string | undefined {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return undefined;
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function optionalNumber(value: unknown): number | undefined {
  return typeof value === 'number' ? value : undefined;
}

function extractTaskId(idOrInput: string | Record<string, unknown>): string {
  if (typeof idOrInput === 'string') return idOrInput.trim();
  if (!isRecord(idOrInput)) return '';
  return firstNonEmptyString(idOrInput.taskId, idOrInput.id) ?? '';
}

function resolveLineIdentifier(agencyIdOrInput: string | Record<string, unknown>): string {
  const id =
    typeof agencyIdOrInput === 'string'
      ? agencyIdOrInput.trim()
      : (firstNonEmptyString(agencyIdOrInput?.agencyId, agencyIdOrInput?.lineId, agencyIdOrInput?.lineName, agencyIdOrInput?.line) ?? '');
  if (!id) throw new Error('Either lineId or agencyId is required');
  return id;
}

function normalizeLookupKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-');
}

function matchAgencyByIdentifier(agencies: readonly AgencyEntity[], trimmed: string): AgencyEntity | undefined {
  const lowered = trimmed.toLowerCase();
  const normalizedTarget = normalizeLookupKey(trimmed);
  return (
    agencies.find((agency) => agency.id === trimmed) ??
    agencies.find((agency) => agency.name.trim() === trimmed) ??
    agencies.find((agency) => agency.name.trim().toLowerCase() === lowered) ??
    agencies.find((agency) => normalizeLookupKey(agency.name) === normalizedTarget)
  );
}

function assertOrFallbackAgencyId(identifier: string, projectId: string | null, available: readonly AgencyEntity[]): string {
  if (available.length === 0) return identifier;
  const scopeLabel = projectId ? 'active project or global profile' : 'global profile';
  const names = available.map((agency) => agency.name).join(', ');
  throw new Error(`Line "${identifier}" not found in the ${scopeLabel}. Available lines: ${names}`);
}

function sleepWithAbort(ms: number, abortSignal?: AbortSignal): Promise<boolean> {
  if (abortSignal?.aborted) return Promise.resolve(true);
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve(true);
    };
    const timer = setTimeout(() => {
      abortSignal?.removeEventListener('abort', onAbort);
      resolve(false);
    }, ms);
    abortSignal?.addEventListener('abort', onAbort, { once: true });
  });
}

function raceWithTimeout<T>(promise: Promise<T>, ms: number): Promise<void> {
  return Promise.race([
    promise.then(
      () => undefined,
      () => undefined,
    ),
    new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, ms);
      timer.unref?.();
    }),
  ]);
}

function createAsyncQueue<T>() {
  const buffer: T[] = [];
  const waiters: Array<(result: IteratorResult<T>) => void> = [];
  let closed = false;

  const push = (item: T) => {
    if (closed) return;
    const waiter = waiters.shift();
    if (waiter) waiter({ value: item, done: false });
    else buffer.push(item);
  };

  const close = () => {
    if (closed) return;
    closed = true;
    while (waiters.length > 0) {
      waiters.shift()?.({ value: undefined as never, done: true });
    }
  };

  const iterable: AsyncIterable<T> = {
    [Symbol.asyncIterator]: () => ({
      next: () => {
        if (buffer.length > 0) return Promise.resolve({ value: buffer.shift() as T, done: false });
        if (closed) return Promise.resolve({ value: undefined as never, done: true });
        return new Promise((resolve) => {
          waiters.push(resolve);
        });
      },
      return: () => {
        close();
        return Promise.resolve({ value: undefined as never, done: true });
      },
    }),
  };

  return { push, close, iterable };
}

function isTerminalTaskEvent(event: TaskExecutionEvent): boolean {
  if (event.status && WAIT_SETTLE_STATES.has(event.status)) return true;
  return (
    event.kind === 'task.completed' ||
    event.kind === 'task.failed' ||
    event.kind === 'task.cancelled' ||
    event.kind === 'task.waiting_human' ||
    event.type === 'done' ||
    event.type === 'error' ||
    event.type === 'human-gate-waiting'
  );
}

function isProgressEvent(event: TaskExecutionEvent): boolean {
  return event.kind !== 'task.updated' && !isTerminalTaskEvent(event);
}

function formatProgressSnapshot(taskId: string, lineId: string, event: TaskExecutionEvent): Record<string, unknown> {
  return {
    entity: 'line_run',
    action: 'progress',
    taskId,
    lineId,
    status: event.status ?? 'running',
    eventKind: event.kind,
    eventType: event.type,
    stepId: event.stepId ?? null,
    stepName: event.stepName ?? null,
    agentName: event.agentName ?? null,
    attempt: event.attempt ?? null,
    passed: event.passed ?? null,
    feedback: event.feedback ?? null,
    error: event.error ?? null,
  };
}

function normalizeBypassEntry(entry: unknown): QualityGateBypass | null {
  if (!isRecord(entry) || typeof entry.stepName !== 'string') return null;
  return {
    stepName: entry.stepName,
    attempt: typeof entry.attempt === 'number' ? entry.attempt : 1,
    maxRetries: typeof entry.maxRetries === 'number' ? entry.maxRetries : 1,
    feedback: typeof entry.feedback === 'string' ? entry.feedback : '',
  };
}

function parseBypassesFromOutput(output: string | null | undefined): QualityGateBypass[] {
  if (!output || !output.includes('Bypass de condição aplicado:')) return [];
  const bypasses: QualityGateBypass[] = [];
  for (const line of output.split(/\r?\n/)) {
    const match = BYPASS_LINE_PATTERN.exec(line.trim());
    if (!match) continue;
    bypasses.push({
      stepName: match[1].trim(),
      attempt: Number.parseInt(match[2], 10),
      maxRetries: Number.parseInt(match[3], 10),
      feedback: match[4].trim(),
    });
  }
  return bypasses;
}

function extractBypassesFromContext(task: TaskEntity): QualityGateBypass[] {
  const rawContext = task.context as Record<string, unknown> | null | undefined;
  if (!Array.isArray(rawContext?.qualityGateBypasses)) return [];
  return rawContext.qualityGateBypasses.map(normalizeBypassEntry).filter((item): item is QualityGateBypass => item !== null);
}

function extractBypassFromTerminalOutcome(task: TaskEntity): QualityGateBypass[] {
  const outcome = task.terminalOutcome;
  if (!outcome) return [];
  const bypassed = outcome.validation === 'quality_gate_bypassed' || outcome.failureCode === 'QUALITY_GATE_BYPASSED';
  if (!bypassed) return [];
  const feedback = outcome.failureMessage ?? outcome.reason ?? 'Quality gate bypassed';
  return [{ stepName: 'quality_gate', attempt: 0, maxRetries: 0, feedback }];
}

function extractQualityGateBypasses(task: TaskEntity): QualityGateBypass[] {
  const fromContext = extractBypassesFromContext(task);
  if (fromContext.length > 0) return fromContext;
  const fromOutput = parseBypassesFromOutput(task.output);
  if (fromOutput.length > 0) return fromOutput;
  return extractBypassFromTerminalOutcome(task);
}

function parseJsonRecord(raw: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function parseWalkthroughFromJson(raw: string): string | null {
  const parsed = parseJsonRecord(raw);
  return parsed ? (firstNonEmptyString(parsed.walkthrough) ?? null) : null;
}

function extractWalkthroughFromOutputJson(output: string | null | undefined): string | null {
  if (!output) return null;
  const stripped = output.trim().replace(OUTCOME_PREFIX_PATTERN, '').trim();
  if (!stripped) return null;
  const direct = parseWalkthroughFromJson(stripped);
  if (direct) return direct;
  const fenced = [...stripped.matchAll(FENCED_JSON_PATTERN)];
  for (let index = fenced.length - 1; index >= 0; index -= 1) {
    const candidate = fenced[index][1]?.trim();
    if (!candidate) continue;
    const parsed = parseWalkthroughFromJson(candidate);
    if (parsed) return parsed;
  }
  const firstBrace = stripped.indexOf('{');
  const lastBrace = stripped.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return parseWalkthroughFromJson(stripped.slice(firstBrace, lastBrace + 1));
  }
  return null;
}

function extractSummaryFromJsonRecord(record: Record<string, unknown>): string | null {
  return firstNonEmptyString(record.walkthrough, record.feedback, record.summary) ?? null;
}

function extractSummaryFromFencedJson(fenced: readonly RegExpExecArray[]): string | null {
  for (let index = fenced.length - 1; index >= 0; index -= 1) {
    const candidate = fenced[index][1]?.trim();
    const parsed = candidate ? parseJsonRecord(candidate) : null;
    if (parsed) return extractSummaryFromJsonRecord(parsed);
  }
  return null;
}

function extractCleanNonJsonText(raw: string | null | undefined): string | null {
  const stripped = raw ? raw.trim().replace(OUTCOME_PREFIX_PATTERN, '').trim() : '';
  if (!stripped) return null;
  const directJson = parseJsonRecord(stripped);
  if (directJson) return extractSummaryFromJsonRecord(directJson);
  const fenced = [...stripped.matchAll(FENCED_JSON_PATTERN)];
  if (fenced.length > 0 && stripped.replace(FENCED_JSON_PATTERN, '').trim() === '') {
    return extractSummaryFromFencedJson(fenced);
  }
  return stripped;
}

function truncateCompactHighlight(text: string, maxChars: number): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxChars) return normalized;
  return `${normalized.slice(0, Math.max(0, maxChars - 3)).trimEnd()}...`;
}

type StationVerificationEntry = {
  station: string;
  attempt: number;
  verification: string;
};

function appendNormalizedArtifacts(items: readonly unknown[] | null | undefined, seen: Set<string>): void {
  if (!items?.length) return;
  for (const item of items) {
    const trimmed = firstNonEmptyString(item);
    if (trimmed) seen.add(trimmed);
  }
}

function collectCompletedStepArtifacts(task: TaskEntity | null): string[] {
  const executions = task?.stepExecutions ?? [];
  const seen = new Set<string>();
  for (const record of executions) {
    if (record.status === 'completed') appendNormalizedArtifacts(record.artifacts, seen);
  }
  return [...seen];
}

function collectCompletedStepVerifications(task: TaskEntity | null): StationVerificationEntry[] {
  if (!task?.stepExecutions?.length) return [];
  const entries: StationVerificationEntry[] = [];
  for (const record of task.stepExecutions) {
    if (record.status !== 'completed') continue;
    const verification = firstNonEmptyString(record.verification);
    if (!verification) continue;
    entries.push({
      station: record.stepName,
      attempt: record.attempt ?? 1,
      verification,
    });
  }
  return entries;
}

function formatCombinedVerification(verifications: readonly StationVerificationEntry[]): string | null {
  if (verifications.length === 0) return null;
  if (verifications.length === 1) return verifications[0].verification;
  return verifications.map((entry) => `[${entry.station}] ${entry.verification}`).join('\n');
}

function selectWalkthroughSourceSteps(task: TaskEntity): StepExecutionRecord[] {
  const completed = (task.stepExecutions ?? []).filter((record) => record.status === 'completed');
  const workSteps = completed.filter((record) => !TERMINAL_STEP_NAMES.has(record.stepName.trim().toLowerCase()));
  return workSteps.length > 0 ? workSteps : completed;
}

function buildStepHighlight(record: StepExecutionRecord): string | null {
  const text = extractCleanNonJsonText(record.observations) ?? extractCleanNonJsonText(record.validation?.feedback) ?? extractCleanNonJsonText(record.output);
  return text ? `${record.stepName}: ${truncateCompactHighlight(text, WALKTHROUGH_HIGHLIGHT_MAX_CHARS)}` : null;
}

function formatWalkthroughSection(title: string, items: readonly string[]): string | null {
  return items.length > 0 ? `${title}:\n${items.map((item) => `- ${item}`).join('\n')}` : null;
}

function synthesizeCompletedWalkthrough(task: TaskEntity): string | null {
  const highlights = selectWalkthroughSourceSteps(task)
    .map(buildStepHighlight)
    .filter((item): item is string => item !== null);
  const artifacts = collectCompletedStepArtifacts(task);
  const verifications = collectCompletedStepVerifications(task).map((entry) => `${entry.station}: ${entry.verification}`);
  const sections = [
    formatWalkthroughSection('Summary', highlights),
    formatWalkthroughSection('Artifacts', artifacts),
    formatWalkthroughSection('Verifications', verifications),
  ].filter((section): section is string => section !== null);
  return sections.length > 0 ? sections.join('\n\n') : extractCleanNonJsonText(task.output);
}

function findLatestCompletedStepWalkthrough(executions: readonly StepExecutionRecord[] | null | undefined): string | null {
  if (!executions?.length) return null;
  for (let index = executions.length - 1; index >= 0; index -= 1) {
    const record = executions[index];
    if (record.status !== 'completed') continue;
    const stepWalkthrough = firstNonEmptyString(record.walkthrough);
    if (stepWalkthrough) return stepWalkthrough;
  }
  return null;
}

function resolveTerminalWalkthrough(task: TaskEntity | null, status: string): string | null {
  if (!task) return null;
  const fromOutcome = firstNonEmptyString(task.terminalOutcome?.walkthrough);
  if (fromOutcome) return fromOutcome;
  const fromStepOrJson = findLatestCompletedStepWalkthrough(task.stepExecutions) ?? extractWalkthroughFromOutputJson(task.output);
  if (fromStepOrJson) return fromStepOrJson;
  return status === 'completed' ? synthesizeCompletedWalkthrough(task) : null;
}

function buildCompactStepSummary(record: StepExecutionRecord): string | null {
  const raw = firstNonEmptyString(record.walkthrough, record.observations, record.output, record.verification, record.validation?.feedback);
  if (!raw) return null;
  if (raw.length <= STEP_SUMMARY_MAX_CHARS) return raw;
  return `${raw.slice(0, STEP_SUMMARY_MAX_CHARS - 3).trimEnd()}...`;
}

function extractStepRecordError(record: StepExecutionRecord): string | null {
  return record.status === 'failed' ? (record.output ?? null) : null;
}

function summarizeStepIdentity(record: StepExecutionRecord) {
  return {
    stepId: record.stepId,
    name: record.stepName,
    stepName: record.stepName,
    agentId: record.agentId ?? null,
    agentName: record.agentName ?? null,
    status: record.status,
    attempt: record.attempt ?? 1,
  };
}

function summarizeStepOutcome(record: StepExecutionRecord) {
  return {
    summary: buildCompactStepSummary(record),
    walkthrough: record.walkthrough ?? null,
    artifacts: record.artifacts ?? [],
    verification: record.verification ?? null,
    validation: record.validation ?? null,
    error: extractStepRecordError(record),
  };
}

function summarizeStepExecution(record: StepExecutionRecord) {
  return {
    ...summarizeStepIdentity(record),
    ...summarizeStepOutcome(record),
    startedAt: record.startedAt ?? null,
    completedAt: record.completedAt ?? null,
  };
}

function summarizeStepExecutions(task: TaskEntity) {
  return (task.stepExecutions ?? []).map(summarizeStepExecution);
}

function extractOutcomeError(task: TaskEntity): string | null {
  const outcome = task.terminalOutcome;
  if (!outcome) return null;
  if (outcome.failureMessage) return outcome.failureMessage;
  return task.status !== 'completed' ? (outcome.reason ?? null) : null;
}

function extractTaskError(task: TaskEntity, fallbackError?: string | null): string | null {
  const fromOutcome = extractOutcomeError(task);
  if (fromOutcome) return fromOutcome;
  if (task.status === 'failed') return task.output || fallbackError || 'Task execution failed';
  return fallbackError ?? null;
}

function taskDetail(task: TaskEntity) {
  return {
    id: task.id,
    title: task.title ?? null,
    type: task.type,
    status: task.status,
    agencyId: task.agencyId ?? null,
    lineId: task.agencyId ?? null,
    projectId: task.projectId ?? null,
    agentId: task.agentId ?? null,
    context: task.context ?? null,
    input: task.input ?? null,
    output: task.output ?? null,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
  };
}

type TaskDetailOptions = {
  includeSteps?: boolean;
  includeComments?: boolean;
};

function richTaskDetail(task: TaskEntity, comments: Array<Record<string, unknown>>, fallbackError?: string | null, options?: TaskDetailOptions) {
  const includeSteps = options?.includeSteps !== false;
  const includeComments = options?.includeComments !== false;
  const steps = includeSteps ? summarizeStepExecutions(task) : [];
  const qualityGateBypasses = extractQualityGateBypasses(task);
  return {
    ...taskDetail(task),
    ...(includeSteps ? { stepExecutions: steps, steps } : {}),
    terminalOutcome: task.terminalOutcome ?? null,
    pendingHumanGate: task.pendingHumanGate ?? null,
    qualityGateBypasses,
    error: extractTaskError(task, fallbackError),
    ...(includeComments ? { comments } : {}),
  };
}

function buildTaskNotFoundResult(taskId: string) {
  return { success: false, error: `Task ${taskId} not found`, code: 'WAIT_FOR_TASK_NOT_FOUND' };
}

function resolveTerminalAction(status: string): 'finished' | 'cancelled' | 'failed' | 'waiting_human' {
  if (status === 'completed') return 'finished';
  if (status === 'waiting_human') return 'waiting_human';
  if (status === 'cancelled') return 'cancelled';
  return 'failed';
}

function buildHumanGateSummary(task: TaskEntity | null) {
  const gate = task?.pendingHumanGate;
  if (!gate) return null;
  return {
    stepId: gate.stepId,
    stepName: gate.stepName,
    stepDescription: gate.stepDescription ?? null,
    attempt: gate.attempt,
    pausedAt: gate.pausedAt,
    destinations: gate.destinations.map((dest) => ({
      id: dest.id,
      name: dest.name,
      stepKind: dest.stepKind,
      isReturn: dest.isReturn,
      isTerminal: dest.isTerminal,
    })),
    receivedHandoff: {
      fromStationName: gate.receivedHandoff.fromStationName ?? null,
      instruction: capText(gate.receivedHandoff.instruction, LINE_RUN_OUTPUT_MAX_CHARS),
      observations: capText(gate.receivedHandoff.observations, LINE_RUN_STEP_SUMMARY_MAX_CHARS),
      artifacts: gate.receivedHandoff.artifacts ?? null,
      verification: capText(gate.receivedHandoff.verification, LINE_RUN_VALIDATION_FEEDBACK_MAX_CHARS),
    },
  };
}

function buildTaskTerminalResult(task: TaskEntity, comments: Array<Record<string, unknown>>, options?: TaskDetailOptions) {
  const detail = richTaskDetail(task, comments, undefined, options);
  if (task.status === 'waiting_human') {
    return {
      success: true,
      entity: 'task',
      action: 'waiting_human',
      waitingForHuman: true,
      humanGate: buildHumanGateSummary(task),
      navigateTo: { panel: 'TASKS_DASHBOARD' },
      nextStep: 'Inform the user that this Line is paused at a human gate awaiting their review and send_task routing decision in Lilka UI or CLI.',
      ...detail,
      timedOut: false,
    };
  }
  const success = task.status === 'completed' && detail.qualityGateBypasses.length === 0;
  return { success, entity: 'task', action: resolveTerminalAction(task.status), ...detail, timedOut: false };
}

function buildTaskTimedOutResult(task: TaskEntity, comments: Array<Record<string, unknown>>, options?: TaskDetailOptions) {
  return { success: false, entity: 'task', action: 'timed_out', ...richTaskDetail(task, comments, undefined, options), timedOut: true };
}

function buildTaskCancelledResult(task: TaskEntity, comments: Array<Record<string, unknown>>, options?: TaskDetailOptions) {
  return { success: false, entity: 'task', action: 'cancelled', ...richTaskDetail(task, comments, undefined, options), timedOut: false, aborted: true };
}

function capText(value: string | null | undefined, maxChars: number): string | null {
  if (!value) return null;
  return value.length <= maxChars ? value : `${value.slice(0, maxChars - 3).trimEnd()}...`;
}

function compactValidationForLineRun(validation: StepExecutionRecord['validation'] | null) {
  if (!validation) return null;
  const feedback = typeof validation.feedback === 'string' ? capText(validation.feedback, LINE_RUN_VALIDATION_FEEDBACK_MAX_CHARS) : validation.feedback;
  return { ...validation, ...(feedback !== undefined ? { feedback } : {}) };
}

function compactStepForLineRun(step: ReturnType<typeof summarizeStepExecution>) {
  return {
    stepId: step.stepId,
    name: step.name,
    stepName: step.stepName,
    agentName: step.agentName,
    status: step.status,
    attempt: step.attempt,
    summary: capText(step.summary, LINE_RUN_STEP_SUMMARY_MAX_CHARS),
    artifacts: step.artifacts,
    verification: capText(step.verification, LINE_RUN_VALIDATION_FEEDBACK_MAX_CHARS),
    validation: compactValidationForLineRun(step.validation),
    error: capText(step.error, LINE_RUN_OUTPUT_MAX_CHARS),
  };
}

function compactTerminalOutcomeForLineRun(outcome: TaskEntity['terminalOutcome'] | null, walkthrough: string | null) {
  if (!outcome) return null;
  const { walkthrough: _dupWalkthrough, ...rest } = outcome;
  const summary = walkthrough && typeof rest.summary === 'string' ? capText(rest.summary, LINE_RUN_STEP_SUMMARY_MAX_CHARS) : rest.summary;
  return { ...rest, ...(summary !== undefined ? { summary } : {}) };
}

function resolveLineRunDetail(lineId: string, task: TaskEntity | null, comments: Array<Record<string, unknown>>, fallbackError: string | null) {
  if (task) return richTaskDetail(task, comments, fallbackError);
  return {
    agencyId: lineId,
    terminalOutcome: null,
    output: null,
    error: fallbackError,
    qualityGateBypasses: [] as QualityGateBypass[],
    steps: [] as ReturnType<typeof summarizeStepExecutions>,
    comments,
  };
}

function resolveLineRunOutput(status: string, walkthrough: string | null, rawOutput: string | null): string | null {
  return walkthrough && status === 'completed' ? capText(rawOutput, LINE_RUN_OUTPUT_MAX_CHARS) : rawOutput;
}

type LineRunTerminalOptions = {
  aborted: boolean;
  timedOut?: boolean;
  fallbackError: string | null;
  includeSteps?: boolean;
  includeComments?: boolean;
};

function buildLineRunOptionalFields(
  detail: ReturnType<typeof resolveLineRunDetail>,
  options: LineRunTerminalOptions,
  timedOut: boolean,
): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  if (options.includeSteps !== false) fields.steps = (detail.steps ?? []).map(compactStepForLineRun);
  if (options.includeComments !== false) fields.comments = detail.comments ?? [];
  if (timedOut) fields.timedOut = true;
  if (options.aborted) fields.aborted = true;
  return fields;
}

function resolveLineRunMeta(task: TaskEntity | null, detail: ReturnType<typeof resolveLineRunDetail>, options: LineRunTerminalOptions) {
  const status = options.aborted ? 'cancelled' : (task?.status ?? 'failed');
  const timedOut = options.timedOut === true && !options.aborted && !WAIT_SETTLE_STATES.has(status);
  const isWaitingHuman = !timedOut && status === 'waiting_human';
  return {
    status,
    timedOut,
    isWaitingHuman,
    action: timedOut ? 'timed_out' : resolveTerminalAction(status),
    success: !timedOut && (isWaitingHuman || (status === 'completed' && detail.qualityGateBypasses.length === 0)),
  };
}

function buildLineRunTerminalResult(
  taskId: string,
  lineId: string,
  task: TaskEntity | null,
  comments: Array<Record<string, unknown>>,
  options: LineRunTerminalOptions,
): Record<string, unknown> {
  const detail = resolveLineRunDetail(lineId, task, comments, options.fallbackError);
  const meta = resolveLineRunMeta(task, detail, options);
  const resolvedLineId = detail.agencyId ?? lineId;
  const verifications = collectCompletedStepVerifications(task);
  const walkthrough = capText(resolveTerminalWalkthrough(task, meta.status), LINE_RUN_WALKTHROUGH_MAX_CHARS);
  return {
    success: meta.success,
    entity: 'line_run',
    action: meta.action,
    taskId,
    id: taskId,
    title: task?.title ?? null,
    lineId: resolvedLineId,
    agencyId: resolvedLineId,
    status: meta.status,
    ...(meta.isWaitingHuman
      ? {
          waitingForHuman: true,
          humanGate: buildHumanGateSummary(task),
          navigateTo: { panel: 'TASKS_DASHBOARD' },
          nextStep: 'Inform the user that this Line is paused at a human gate awaiting their review and send_task routing decision in Lilka UI or CLI.',
        }
      : {}),
    walkthrough,
    artifacts: collectCompletedStepArtifacts(task),
    verifications,
    verification: formatCombinedVerification(verifications),
    terminalOutcome: compactTerminalOutcomeForLineRun(detail.terminalOutcome, walkthrough),
    output: resolveLineRunOutput(meta.status, walkthrough, detail.output),
    error: detail.error,
    qualityGateBypasses: detail.qualityGateBypasses,
    ...buildLineRunOptionalFields(detail, options, meta.timedOut),
  };
}

function resolveOptionalPositiveMs(raw: unknown): number | undefined {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) return undefined;
  return Math.max(1, Math.floor(raw));
}

function resolveOptionalTimeoutMs(timeoutSeconds?: number): number | undefined {
  if (typeof timeoutSeconds !== 'number' || !Number.isFinite(timeoutSeconds) || timeoutSeconds <= 0) return undefined;
  return Math.max(1, Math.floor(timeoutSeconds)) * 1000;
}

function resolveTimeoutMsFromInput(input: Record<string, unknown>, explicitSeconds?: number): number | undefined {
  if (explicitSeconds !== undefined) return resolveOptionalTimeoutMs(explicitSeconds);
  return resolveOptionalPositiveMs(input.timeoutMs) ?? resolveOptionalTimeoutMs(optionalNumber(input.timeoutSeconds));
}

function resolvePollMsFromInput(input: Record<string, unknown>, fallbackSeconds: number): number {
  const rawMs = resolveOptionalPositiveMs(input.pollIntervalMs);
  if (rawMs !== undefined) return Math.max(100, rawMs);
  const seconds = optionalNumber(input.pollIntervalSeconds) ?? fallbackSeconds;
  return Math.max(1, Math.floor(seconds)) * 1000;
}

function startTimeoutAbortTimer(timeoutMs: number | undefined, onTimeout: () => void): ReturnType<typeof setTimeout> | undefined {
  if (timeoutMs === undefined) return undefined;
  const handle = setTimeout(onTimeout, timeoutMs);
  handle.unref?.();
  return handle;
}

function waitForSignalAbort(signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    signal.addEventListener('abort', () => resolve(), { once: true });
  });
}

function computePollWaitSlice(deadline: number | undefined, pollMs: number): number | null {
  if (deadline === undefined) return pollMs;
  const remaining = deadline - Date.now();
  return remaining <= 0 ? null : Math.min(pollMs, remaining);
}

function buildOriginTaskContext(scope: ToolScope): Record<string, string> | undefined {
  const context: Record<string, string> = {};
  if (scope.agentId) context.originAgentId = scope.agentId;
  const originModelId = firstNonEmptyString(scope.activeModel?.id);
  if (originModelId) context.originModelId = originModelId;
  return Object.keys(context).length > 0 ? context : undefined;
}

function resolveTaskPromptInput(input: Record<string, unknown>, taskType: string): string | undefined {
  const direct = optionalString(input.input);
  if (direct !== undefined) return direct;
  if (taskType === 'agency') {
    const prompt = optionalString(input.prompt);
    if (prompt !== undefined) return prompt;
  }
  return isRecord(input.parameters) ? JSON.stringify(input.parameters) : undefined;
}

function resolveCreateTaskType(input: Record<string, unknown>, rawLineRef: string | undefined): string {
  const explicit = optionalString(input.type);
  if (explicit) return explicit;
  if (rawLineRef) return 'agency';
  if (optionalString(input.commandId)) return 'command';
  if (optionalString(input.agentId)) return 'agent';
  return '';
}

function resolveDependsOnTaskId(input: Record<string, unknown>, scope: ToolScope): string | undefined {
  const raw = optionalString(input.dependsOnTaskId);
  if (!raw) return undefined;
  if (raw.toLowerCase() === 'current') return scope.taskId ?? undefined;
  return raw;
}

function resolveTaskLineageFields(input: Record<string, unknown>, scope: ToolScope) {
  const dependsOnTaskId = resolveDependsOnTaskId(input, scope);
  return {
    agentId: optionalString(input.agentId) ?? scope.agentId ?? undefined,
    spawnedByTaskId: scope.taskId ?? optionalString(input.spawnedByTaskId),
    ...(dependsOnTaskId ? { dependsOnTaskId } : {}),
    conversationId: scope.conversationId ?? optionalString(input.conversationId),
  };
}

function buildCreateTaskPayload(params: {
  input: Record<string, unknown>;
  scope: ToolScope;
  taskType: string;
  agencyId: string | undefined;
  projectId: string | null;
  autoStart: boolean;
}) {
  const { input, scope, taskType, agencyId, projectId, autoStart } = params;
  const context = buildOriginTaskContext(scope);
  return {
    type: taskType as never,
    title: firstNonEmptyString(input.title) ?? null,
    agencyId,
    commandId: optionalString(input.commandId),
    ...resolveTaskLineageFields(input, scope),
    input: resolveTaskPromptInput(input, taskType),
    projectId: projectId ?? undefined,
    ...(typeof input.useWorktree === 'boolean' ? { useWorktree: input.useWorktree } : {}),
    workspaceStrategy: input.workspaceStrategy as never,
    ...(context ? { context } : {}),
    autoStart,
    executionVenue: 'local' as const,
  };
}

function resolveWaitInputs(
  taskIdOrInput: string | Record<string, unknown>,
  timeoutSeconds: number | undefined,
  pollIntervalSeconds: number,
): { taskId: string; timeoutMs: number | undefined; pollMs: number; includeSteps: boolean; includeComments: boolean } {
  const input = isRecord(taskIdOrInput) ? taskIdOrInput : {};
  return {
    taskId: extractTaskId(taskIdOrInput),
    timeoutMs: resolveTimeoutMsFromInput(input, timeoutSeconds),
    pollMs: resolvePollMsFromInput(input, pollIntervalSeconds),
    includeSteps: input.includeSteps !== false,
    includeComments: input.includeComments !== false,
  };
}

/** `tasks` capability: task history, blocking/streaming Line execution and collaboration comments. */
@Injectable()
export class DotAgentsTaskCapabilityService {
  constructor(
    private readonly taskRepository: TaskRepository,
    private readonly createTask: CreateTaskUseCase,
    private readonly workspaceMappers: WorkspaceToolsMappers,
    @Optional() private readonly taskComments?: TaskCommentService,
    @Optional() private readonly executeTask?: ExecuteTaskUseCase,
    @Optional() private readonly agencyRepository?: AgencyRepository,
    @Optional() private readonly liveEvents?: TaskLiveEventService,
    @Optional() private readonly abortRegistry?: TaskAbortRegistryService,
    @Optional() private readonly cancelTask?: CancelTaskUseCase,
  ) {}

  build(scope?: { projectId?: string | null; activeModel?: { id?: string } | null }): Record<string, unknown> {
    const activeProjectId = scope?.projectId ?? null;
    const defaultActiveModel = scope?.activeModel ?? null;
    const withDefaultActiveModel = (callScope: ToolScope): ToolScope => (callScope.activeModel ? callScope : { ...callScope, activeModel: defaultActiveModel });
    return {
      list: () => this.list(activeProjectId),
      get: (idOrInput: string | Record<string, unknown>) => this.get(idOrInput, activeProjectId),
      create: (input: Record<string, unknown>, callScope: ToolScope, abortSignal?: AbortSignal) =>
        this.create(input, withDefaultActiveModel(callScope), abortSignal),
      listByAgency: (agencyIdOrInput: string | Record<string, unknown>) => this.listByAgency(agencyIdOrInput, activeProjectId),
      listByStatus: (status: string) => this.listByStatus(status, activeProjectId),
      waitForTask: (taskIdOrInput: string | Record<string, unknown>, timeoutSeconds?: number, pollIntervalSeconds?: number, abortSignal?: AbortSignal) =>
        this.waitForTask(taskIdOrInput, timeoutSeconds, pollIntervalSeconds, activeProjectId, abortSignal),
      listComments: (input: Record<string, unknown>, projectId: string | null) => this.listComments(input, projectId),
      postComments: (input: Record<string, unknown>, projectId: string | null, agentId: string | null) => this.postComments(input, projectId, agentId),
    };
  }

  private async loadGlobalAgencies(): Promise<AgencyEntity[]> {
    const repo = this.agencyRepository;
    if (!repo || typeof repo.findAll !== 'function') return [];
    const all = await repo.findAll();
    return all.filter((agency) => !agency.projectId);
  }

  private async resolveNamedAgency(trimmed: string, projectId: string | null): Promise<string> {
    const projectAgencies = projectId ? await this.agencyRepository!.findByProjectId(projectId as UUID) : [];
    const projectMatch = matchAgencyByIdentifier(projectAgencies, trimmed);
    if (projectMatch) return projectMatch.id;

    const globalAgencies = await this.loadGlobalAgencies();
    const globalMatch = matchAgencyByIdentifier(globalAgencies, trimmed);
    if (globalMatch) return globalMatch.id;

    return assertOrFallbackAgencyId(trimmed, projectId, [...projectAgencies, ...globalAgencies]);
  }

  private resolveAgencyId(rawIdentifier: string | undefined, projectId: string | null): Promise<string | undefined> {
    const trimmed = rawIdentifier?.trim();
    if (!trimmed) return Promise.resolve(undefined);
    if (UUID_PATTERN.test(trimmed) || !this.agencyRepository) return Promise.resolve(trimmed);
    return this.resolveNamedAgency(trimmed, projectId);
  }

  private async loadRecentComments(taskId: string): Promise<Array<Record<string, unknown>>> {
    if (!this.taskComments) return [];
    try {
      const page = await this.taskComments.list({ taskId, limit: DEFAULT_COMMENTS_LIMIT });
      return page.comments.map((comment) => ({
        id: comment.id,
        body: comment.body,
        authorType: comment.authorType,
        authorId: comment.authorId ?? null,
        authorName: comment.authorName ?? null,
        stepId: comment.stepId ?? null,
        attempt: comment.attempt ?? null,
        evidence: comment.evidence ?? [],
        createdAt: comment.createdAt,
      }));
    } catch {
      return [];
    }
  }

  private async list(activeProjectId: string | null) {
    const tasks = await this.taskRepository.findAll();
    const visible = activeProjectId ? tasks.filter((task) => task.projectId === activeProjectId) : tasks;
    return visible.map((task) => this.workspaceMappers.mapTaskSummary(task));
  }

  private async get(idOrInput: string | Record<string, unknown>, activeProjectId: string | null) {
    const taskId = extractTaskId(idOrInput);
    const task = taskId ? await this.taskRepository.findById(taskId) : null;
    if (!task || (activeProjectId && task.projectId !== activeProjectId)) {
      return { error: `Task ${taskId} not found` };
    }
    return richTaskDetail(task, await this.loadRecentComments(task.id));
  }

  private async *create(input: Record<string, unknown>, scope: ToolScope, abortSignal?: AbortSignal): AsyncGenerator<Record<string, unknown>, void, unknown> {
    const projectId = scope.projectId ?? optionalString(input.projectId) ?? null;
    const rawLineRef = firstNonEmptyString(input.agencyId, input.lineId, input.lineName, input.line);
    const taskType = resolveCreateTaskType(input, rawLineRef);
    const resolvedDependsOn = resolveDependsOnTaskId(input, scope);
    const shouldWait = input.wait !== false && !resolvedDependsOn;

    if (shouldWait && taskType === 'agency') {
      yield* this.executeBlockingLineTask(input, scope, projectId, abortSignal);
      return;
    }

    const agencyId = taskType === 'agency' ? await this.resolveAgencyId(rawLineRef, projectId) : rawLineRef;
    const payload = buildCreateTaskPayload({ input, scope, taskType, agencyId, projectId, autoStart: true });
    const result = await this.createTask.execute(payload);
    const task = result.task;
    const taskId = task?.id ?? result.cloudTask?.id;

    if (shouldWait && taskId) {
      yield await this.waitForTask(
        {
          taskId,
          timeoutMs: optionalNumber(input.timeoutMs),
          timeoutSeconds: optionalNumber(input.timeoutSeconds),
          pollIntervalMs: optionalNumber(input.pollIntervalMs),
          pollIntervalSeconds: optionalNumber(input.pollIntervalSeconds),
          includeSteps: input.includeSteps,
          includeComments: input.includeComments,
        },
        undefined,
        undefined,
        projectId,
        abortSignal,
      );
      return;
    }

    yield {
      success: true,
      entity: 'task',
      action: 'created',
      id: taskId,
      title: task?.title ?? firstNonEmptyString(input.title) ?? null,
      type: task?.type ?? taskType,
      lineId: agencyId ?? null,
      dependsOnTaskId: task?.dependsOnTaskId ?? null,
      navigateTo: { panel: 'TASKS_DASHBOARD' },
      status: task?.status ?? result.cloudTask?.status,
      spawnedByTaskId: task?.spawnedByTaskId ?? null,
    };
  }

  private startLineExecution(executeTask: ExecuteTaskUseCase | undefined, taskId: string, onError: (msg: string) => void): Promise<void> | null {
    if (!executeTask) return null;
    return Promise.resolve()
      .then(() => executeTask.execute(taskId))
      .catch((error: unknown) => {
        onError(error instanceof Error ? error.message : String(error));
      });
  }

  private createLineAbortWiring(
    taskId: string,
    subController: AbortController,
    queue: ReturnType<typeof createAsyncQueue<Record<string, unknown>>>,
  ): { triggerCancel: () => void; getCancelPromise: () => Promise<unknown> | undefined } {
    const abortRegistry = this.abortRegistry;
    const cancelTask = this.cancelTask;
    let cancelPromise: Promise<unknown> | undefined;
    const triggerCancel = () => {
      abortRegistry?.abort(taskId);
      if (cancelTask) {
        cancelPromise ??= cancelTask
          .execute(taskId, { actorType: 'system', summary: 'Parent turn aborted create_task', reason: 'cancelled' })
          .catch(() => undefined);
      }
      subController.abort();
      queue.close();
    };
    return { triggerCancel, getCancelPromise: () => cancelPromise };
  }

  private async resolveRequiredLineId(input: Record<string, unknown>, projectId: string | null): Promise<string> {
    const rawLineRef = firstNonEmptyString(input.agencyId, input.lineId, input.lineName, input.line, input.name);
    if (!rawLineRef) throw new Error('Either lineId, agencyId, or lineName is required');
    return (await this.resolveAgencyId(rawLineRef, projectId)) ?? rawLineRef;
  }

  private async createPendingLineTask(input: Record<string, unknown>, scope: ToolScope, agencyId: string, projectId: string | null): Promise<TaskEntity> {
    const payload = buildCreateTaskPayload({ input, scope, taskType: 'agency', agencyId, projectId, autoStart: false });
    const created = await this.createTask.execute(payload);
    if (!created.task?.id) throw new Error(`Failed to create task for line "${agencyId}"`);
    return created.task;
  }

  private async settleLineRunCleanup(params: {
    abortSignal?: AbortSignal;
    triggerCancel: () => void;
    timeoutHandle?: ReturnType<typeof setTimeout>;
    subController: AbortController;
    queue: ReturnType<typeof createAsyncQueue<Record<string, unknown>>>;
    driver: Promise<void>;
    getCancelPromise: () => Promise<unknown> | undefined;
  }): Promise<void> {
    const { abortSignal, triggerCancel, timeoutHandle, subController, queue, driver, getCancelPromise } = params;
    if (timeoutHandle) clearTimeout(timeoutHandle);
    abortSignal?.removeEventListener('abort', triggerCancel);
    subController.abort();
    queue.close();
    await raceWithTimeout(driver, abortSignal?.aborted ? CANCEL_SETTLE_MS : PROGRESS_DRAIN_MS);
    const pendingCancel = getCancelPromise();
    if (pendingCancel) await raceWithTimeout(pendingCancel, CANCEL_SETTLE_MS);
  }

  private async *executeBlockingLineTask(
    input: Record<string, unknown>,
    scope: ToolScope,
    projectId: string | null,
    abortSignal?: AbortSignal,
  ): AsyncGenerator<Record<string, unknown>, void, unknown> {
    const agencyId = await this.resolveRequiredLineId(input, projectId);
    const includeSteps = input.includeSteps !== false;
    const includeComments = input.includeComments !== false;
    if (abortSignal?.aborted) {
      yield buildLineRunTerminalResult('', agencyId, null, [], {
        aborted: true,
        fallbackError: 'Aborted before starting Line execution',
        includeSteps,
        includeComments,
      });
      return;
    }

    const createdTask = await this.createPendingLineTask(input, scope, agencyId, projectId);
    const runState = this.startBlockingLineRunState(createdTask.id, agencyId, input, projectId, abortSignal);

    try {
      for await (const progress of runState.queue.iterable) {
        yield progress;
      }
    } finally {
      await this.settleLineRunCleanup(runState.cleanup);
    }

    const finalTask = (await this.taskRepository.findById(createdTask.id)) ?? createdTask;
    const comments = await this.loadOptionalComments(createdTask.id, includeComments);
    yield buildLineRunTerminalResult(createdTask.id, agencyId, finalTask, comments, {
      aborted: Boolean(abortSignal?.aborted),
      timedOut: runState.isTimedOut(),
      fallbackError: runState.getExecutionError(),
      includeSteps,
      includeComments,
    });
  }

  private startBlockingLineRunState(taskId: string, agencyId: string, input: Record<string, unknown>, projectId: string | null, abortSignal?: AbortSignal) {
    const liveEvents = this.liveEvents;
    const subController = new AbortController();
    const queue = createAsyncQueue<Record<string, unknown>>();
    const { triggerCancel, getCancelPromise } = this.createLineAbortWiring(taskId, subController, queue);
    const timeoutMs = resolveTimeoutMsFromInput(input);
    const pollMs = resolvePollMsFromInput(input, 1);
    let executionError: string | null = null;
    let timedOut = false;

    abortSignal?.addEventListener('abort', triggerCancel, { once: true });
    const timeoutHandle = startTimeoutAbortTimer(timeoutMs, () => {
      timedOut = true;
      subController.abort();
      queue.close();
    });
    const pump = liveEvents ? this.pumpLineProgressEvents(liveEvents, taskId, agencyId, subController.signal, queue) : null;
    const executionPromise = this.startLineExecution(this.executeTask, taskId, (msg) => {
      executionError = msg;
    });
    const driver = this.driveLineExecutionLifecycle({
      taskId,
      projectId,
      executionPromise,
      pump,
      liveEvents,
      subController,
      queue,
      timeoutMs,
      pollMs,
      abortSignal,
    });
    return {
      queue,
      isTimedOut: () => timedOut,
      getExecutionError: () => executionError,
      cleanup: { abortSignal, triggerCancel, timeoutHandle, subController, queue, driver, getCancelPromise },
    };
  }

  private pumpLineProgressEvents(
    liveEvents: TaskLiveEventService,
    taskId: string,
    lineId: string,
    signal: AbortSignal,
    queue: ReturnType<typeof createAsyncQueue<Record<string, unknown>>>,
  ): Promise<void> {
    return (async () => {
      try {
        for await (const event of liveEvents.subscribe(taskId, signal)) {
          if (isProgressEvent(event)) {
            queue.push(formatProgressSnapshot(taskId, lineId, event));
          }
          if (isTerminalTaskEvent(event)) break;
        }
      } catch {
        // Subscription ended cleanly on abort or completion.
      }
    })();
  }

  private driveLineExecutionLifecycle(params: {
    taskId: string;
    projectId: string | null;
    executionPromise: Promise<void> | null;
    pump: Promise<void> | null;
    liveEvents: TaskLiveEventService | undefined;
    subController: AbortController;
    queue: ReturnType<typeof createAsyncQueue<Record<string, unknown>>>;
    timeoutMs?: number;
    pollMs: number;
    abortSignal?: AbortSignal;
  }): Promise<void> {
    const { taskId, projectId, executionPromise, pump, liveEvents, subController, queue, timeoutMs, pollMs, abortSignal } = params;
    return (async () => {
      try {
        if (executionPromise) {
          await Promise.race([executionPromise, waitForSignalAbort(subController.signal)]);
          if (pump && !subController.signal.aborted) await raceWithTimeout(pump, PROGRESS_DRAIN_MS);
        } else if (pump && liveEvents) {
          const current = await this.findScopedTask(taskId, projectId);
          if (!current || !WAIT_SETTLE_STATES.has(current.status)) {
            await pump;
          }
        } else {
          await this.waitForTaskByPolling(taskId, timeoutMs, pollMs, projectId, abortSignal);
        }
      } finally {
        subController.abort();
        queue.close();
      }
    })();
  }

  private async listByAgency(agencyIdOrInput: string | Record<string, unknown>, activeProjectId: string | null) {
    const rawIdentifier = resolveLineIdentifier(agencyIdOrInput);
    const agencyId = (await this.resolveAgencyId(rawIdentifier, activeProjectId)) ?? rawIdentifier;
    const tasks = await this.taskRepository.findByAgencyId(agencyId);
    const visible = activeProjectId ? tasks.filter((task) => task.projectId === activeProjectId) : tasks;
    return visible.map((task) => this.workspaceMappers.mapTaskSummary(task));
  }

  private async listByStatus(status: string, activeProjectId: string | null) {
    const tasks = await this.taskRepository.findByStatus(status as TaskEntity['status']);
    const visible = activeProjectId ? tasks.filter((task) => task.projectId === activeProjectId) : tasks;
    return visible.map((task) => this.workspaceMappers.mapTaskSummary(task));
  }

  private async findScopedTask(taskId: string, activeProjectId: string | null): Promise<TaskEntity | null> {
    const task = await this.taskRepository.findById(taskId);
    if (!task || (activeProjectId && task.projectId !== activeProjectId)) return null;
    return task;
  }

  private loadOptionalComments(taskId: string, includeComments: boolean): Promise<Array<Record<string, unknown>>> {
    return includeComments ? this.loadRecentComments(taskId) : Promise.resolve([]);
  }

  private loadCommentsForWait(taskId: string, detailOptions?: TaskDetailOptions): Promise<Array<Record<string, unknown>>> {
    return this.loadOptionalComments(taskId, detailOptions?.includeComments !== false);
  }

  private async waitForTask(
    taskIdOrInput: string | Record<string, unknown>,
    timeoutSeconds?: number,
    pollIntervalSeconds = 2,
    activeProjectId: string | null = null,
    abortSignal?: AbortSignal,
  ) {
    const { taskId, timeoutMs, pollMs, includeSteps, includeComments } = resolveWaitInputs(taskIdOrInput, timeoutSeconds, pollIntervalSeconds);
    const detailOptions: TaskDetailOptions = { includeSteps, includeComments };
    const initialTask = taskId ? await this.findScopedTask(taskId, activeProjectId) : null;
    if (!initialTask) return buildTaskNotFoundResult(taskId);
    if (abortSignal?.aborted) return buildTaskCancelledResult(initialTask, await this.loadCommentsForWait(taskId, detailOptions), detailOptions);
    if (WAIT_SETTLE_STATES.has(initialTask.status))
      return buildTaskTerminalResult(initialTask, await this.loadCommentsForWait(taskId, detailOptions), detailOptions);

    const liveEvents = this.liveEvents;
    if (liveEvents) {
      return this.waitForTaskByEvents(liveEvents, initialTask, timeoutMs, activeProjectId, abortSignal, detailOptions);
    }
    return this.waitForTaskByPolling(taskId, timeoutMs, pollMs, activeProjectId, abortSignal, detailOptions);
  }

  private async consumeUntilTerminalTask(
    iterator: AsyncIterator<TaskExecutionEvent>,
    initialNext: Promise<IteratorResult<TaskExecutionEvent>>,
    taskId: string,
    activeProjectId: string | null,
  ): Promise<TaskEntity | null> {
    let nextEventPromise = initialNext;
    for (;;) {
      const next = await nextEventPromise;
      if (next.done) return null;
      if (isTerminalTaskEvent(next.value)) {
        const finished = await this.findScopedTask(taskId, activeProjectId);
        if (finished && WAIT_SETTLE_STATES.has(finished.status)) return finished;
      }
      nextEventPromise = iterator.next();
    }
  }

  private async buildPostWaitResult(
    initialTask: TaskEntity,
    activeProjectId: string | null,
    timedOut: boolean,
    abortSignal?: AbortSignal,
    detailOptions?: TaskDetailOptions,
  ) {
    const latest = (await this.findScopedTask(initialTask.id, activeProjectId)) ?? initialTask;
    const comments = await this.loadCommentsForWait(initialTask.id, detailOptions);
    if (abortSignal?.aborted) return buildTaskCancelledResult(latest, comments, detailOptions);
    if (WAIT_SETTLE_STATES.has(latest.status)) return buildTaskTerminalResult(latest, comments, detailOptions);
    return timedOut ? buildTaskTimedOutResult(latest, comments, detailOptions) : buildTaskCancelledResult(latest, comments, detailOptions);
  }

  private async waitForTaskByEvents(
    liveEvents: TaskLiveEventService,
    initialTask: TaskEntity,
    timeoutMs: number | undefined,
    activeProjectId: string | null,
    abortSignal?: AbortSignal,
    detailOptions?: TaskDetailOptions,
  ) {
    const taskId = initialTask.id;
    const waitController = new AbortController();
    let timedOut = false;
    const onAbort = () => waitController.abort();
    abortSignal?.addEventListener('abort', onAbort, { once: true });
    const timeoutHandle = startTimeoutAbortTimer(timeoutMs, () => {
      timedOut = true;
      waitController.abort();
    });

    const iterator = liveEvents.subscribe(taskId, waitController.signal)[Symbol.asyncIterator]();
    const initialNext = iterator.next();
    try {
      const rechecked = await this.findScopedTask(taskId, activeProjectId);
      if (!rechecked) return buildTaskNotFoundResult(taskId);
      const terminalTask = WAIT_SETTLE_STATES.has(rechecked.status)
        ? rechecked
        : await this.consumeUntilTerminalTask(iterator, initialNext, taskId, activeProjectId);
      if (terminalTask) {
        return buildTaskTerminalResult(terminalTask, await this.loadCommentsForWait(taskId, detailOptions), detailOptions);
      }
    } catch {
      // Aborted or timed out.
    } finally {
      if (timeoutHandle) clearTimeout(timeoutHandle);
      abortSignal?.removeEventListener('abort', onAbort);
      waitController.abort();
      await iterator.return?.().catch(() => undefined);
    }

    return this.buildPostWaitResult(initialTask, activeProjectId, timedOut, abortSignal, detailOptions);
  }

  private async evaluatePollTick(
    taskId: string,
    deadline: number | undefined,
    pollMs: number,
    activeProjectId: string | null,
    abortSignal?: AbortSignal,
    detailOptions?: TaskDetailOptions,
  ) {
    const task = await this.findScopedTask(taskId, activeProjectId);
    if (!task) return { done: true as const, result: buildTaskNotFoundResult(taskId) };
    if (abortSignal?.aborted)
      return { done: true as const, result: buildTaskCancelledResult(task, await this.loadCommentsForWait(taskId, detailOptions), detailOptions) };
    if (WAIT_SETTLE_STATES.has(task.status))
      return { done: true as const, result: buildTaskTerminalResult(task, await this.loadCommentsForWait(taskId, detailOptions), detailOptions) };

    const waitSliceMs = computePollWaitSlice(deadline, pollMs);
    if (waitSliceMs === null)
      return { done: true as const, result: buildTaskTimedOutResult(task, await this.loadCommentsForWait(taskId, detailOptions), detailOptions) };
    if (await sleepWithAbort(waitSliceMs, abortSignal)) {
      return { done: true as const, result: buildTaskCancelledResult(task, await this.loadCommentsForWait(taskId, detailOptions), detailOptions) };
    }
    return { done: false as const };
  }

  private async waitForTaskByPolling(
    taskId: string,
    timeoutMs: number | undefined,
    pollMs: number,
    activeProjectId: string | null,
    abortSignal?: AbortSignal,
    detailOptions?: TaskDetailOptions,
  ) {
    const deadline = timeoutMs !== undefined ? Date.now() + timeoutMs : undefined;
    for (;;) {
      const tick = await this.evaluatePollTick(taskId, deadline, pollMs, activeProjectId, abortSignal, detailOptions);
      if (tick.done) return tick.result;
    }
  }

  private async requireProjectTask(taskId: string, projectId: string | null): Promise<TaskEntity> {
    if (!projectId) throw new Error('Task access requires an active project');
    const task = await this.taskRepository.findById(taskId);
    if (!task || task.projectId !== projectId) throw new Error(`Task ${taskId} was not found in the active project`);
    return task;
  }

  private async listComments(input: Record<string, unknown>, projectId: string | null) {
    const task = await this.requireProjectTask(extractTaskId(input), projectId);
    if (!this.taskComments) throw new Error('Task comments are unavailable');
    const page = await this.taskComments.list({
      taskId: task.id,
      stepId: optionalString(input.stepId),
      attempt: optionalNumber(input.attempt),
      cursor: optionalString(input.cursor),
      limit: optionalNumber(input.limit),
    });
    return {
      success: true,
      entity: 'task_comments',
      action: 'listed',
      id: task.id,
      taskId: task.id,
      comments: page.comments.map((comment) => ({
        id: comment.id,
        body: comment.body,
        authorType: comment.authorType,
        authorId: comment.authorId ?? null,
        authorName: comment.authorName ?? null,
        stepId: comment.stepId ?? null,
        attempt: comment.attempt ?? null,
        evidence: comment.evidence ?? [],
        createdAt: comment.createdAt,
      })),
      nextCursor: page.nextCursor,
    };
  }

  private async postComments(input: Record<string, unknown>, projectId: string | null, agentId: string | null) {
    const task = await this.requireProjectTask(extractTaskId(input), projectId);
    if (!this.taskComments) throw new Error('Task comments are unavailable');
    const comment = await this.taskComments.append({
      taskId: task.id,
      body: String(input.body ?? ''),
      evidence: (input.evidence as TaskCommentEvidence[] | undefined) ?? null,
      authorType: 'agent',
      authorId: agentId ?? null,
      externalAgent: true,
    });
    return {
      success: true,
      entity: 'task_comment',
      action: 'posted',
      id: comment.id,
      taskId: task.id,
      createdAt: comment.createdAt,
      authorId: comment.authorId,
    };
  }
}
