import type { INestApplicationContext } from '@nestjs/common';
import { DataSource, type FindOptionsWhere, MoreThanOrEqual, Not, type Repository } from 'typeorm';
import { ExecutionTraceService, type FullExecutionExport } from '@/server/lilka/messages/journal/application/services/execution-trace.service';
import type { ExecutionModelCallEntity } from '@/server/lilka/messages/journal/domain/entities/execution-model-call.entity';
import { ExecutionTraceEntity } from '@/server/lilka/messages/journal/domain/entities/execution-trace.entity';
import type { TraceEventEntity } from '@/server/lilka/messages/journal/domain/entities/trace-event.entity';
import { isNonZeroCommandExitPayload } from '@/server/shared/helpers/tool-execution-outcome';
import type { CliChildTraceSummary, CliToolErrorCategory, CliTraceDiagnostics, CliTraceSummary } from '../../types';

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function isNonNegativeFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function extractInputTokens(rawUsage: unknown): number | null {
  const usage = asRecord(rawUsage);
  if (!usage) return null;
  const candidates = [usage.inputTokens, usage.promptTokens, usage.input_tokens, usage.prompt_tokens];
  const found = candidates.find(isNonNegativeFiniteNumber);
  return found ?? null;
}

function finiteNumberOrMax(value: number): number {
  return Number.isFinite(value) ? value : Number.MAX_SAFE_INTEGER;
}

function parseTimestampString(value: string): number {
  const parsed = Date.parse(value);
  return finiteNumberOrMax(parsed);
}

function toTimestampMs(value: unknown): number {
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') return finiteNumberOrMax(value);
  return typeof value === 'string' ? parseTimestampString(value) : Number.MAX_SAFE_INTEGER;
}

function compareModelCallsChronologically(left: ExecutionModelCallEntity, right: ExecutionModelCallEntity): number {
  const preparedDiff = toTimestampMs(left.preparedAt) - toTimestampMs(right.preparedAt);
  if (preparedDiff !== 0) return preparedDiff;
  return toTimestampMs(left.createdAt) - toTimestampMs(right.createdAt);
}

function extractFirstStepTokensFromRecord(record: Record<string, unknown> | null): number | null {
  if (!record) return null;
  const direct = [record.firstStepInputTokens, record.first_step_input_tokens].find(isNonNegativeFiniteNumber);
  if (direct !== undefined) return direct;
  const metadata = asRecord(record.metadata);
  if (!metadata) return null;
  const fromMeta = [metadata.firstStepInputTokens, metadata.first_step_input_tokens].find(isNonNegativeFiniteNumber);
  return fromMeta ?? null;
}

function extractModelCallFirstStepTokens(call: ExecutionModelCallEntity): number | null {
  const fromUsage = extractFirstStepTokensFromRecord(asRecord(call.usage));
  if (fromUsage !== null) return fromUsage;
  return extractFirstStepTokensFromRecord(asRecord(call as unknown));
}

function findFirstModelCallFirstStepTokens(modelCalls: ExecutionModelCallEntity[]): number | null {
  const chronologicalCalls = [...modelCalls].sort(compareModelCallsChronologically);
  for (const call of chronologicalCalls) {
    if (call.phase === 'compaction') continue;
    const tokens = extractModelCallFirstStepTokens(call);
    if (tokens !== null) return tokens;
  }
  return null;
}

function findFirstModelCallInputTokens(modelCalls: ExecutionModelCallEntity[]): number | null {
  const chronologicalCalls = [...modelCalls].sort(compareModelCallsChronologically);
  for (const call of chronologicalCalls) {
    if (call.phase === 'compaction') continue;
    const tokens = extractInputTokens(call.usage);
    if (tokens !== null) return tokens;
  }
  return null;
}

function isStepEvent(event: TraceEventEntity): boolean {
  return event.type === 'finish-step' || event.type === 'model.step' || event.type.startsWith('model.step.');
}

function isModelResponseEvent(event: TraceEventEntity): boolean {
  return event.type === 'model.response' || event.type.startsWith('model.response.');
}

function extractEventFirstStepTokens(event: TraceEventEntity): number | null {
  const payload = asRecord(event.payload);
  if (!payload) return null;
  if (isStepEvent(event)) {
    return extractFirstStepTokensFromRecord(payload) ?? extractInputTokens(payload.usage) ?? extractInputTokens(payload);
  }
  if (!isModelResponseEvent(event)) return null;
  return extractFirstStepTokensFromRecord(payload) ?? extractFirstStepTokensFromRecord(asRecord(payload.usage));
}

function findFirstEventFirstStepTokens(events: TraceEventEntity[]): number | null {
  for (const event of events) {
    const tokens = extractEventFirstStepTokens(event);
    if (tokens !== null) return tokens;
  }
  return null;
}

function extractEventUsageInputTokens(event: TraceEventEntity): number | null {
  if (!isModelResponseEvent(event)) return null;
  const payload = asRecord(event.payload);
  return payload ? extractInputTokens(payload.usage) : null;
}

function findFirstEventInputTokens(events: TraceEventEntity[]): number | null {
  for (const event of events) {
    const tokens = extractEventUsageInputTokens(event);
    if (tokens !== null) return tokens;
  }
  return null;
}

export function computeFirstTurnInputTokens(modelCalls: ExecutionModelCallEntity[], events: TraceEventEntity[]): number {
  const fromCallFirstStep = findFirstModelCallFirstStepTokens(modelCalls);
  if (fromCallFirstStep !== null) return fromCallFirstStep;
  const fromEventFirstStep = findFirstEventFirstStepTokens(events);
  if (fromEventFirstStep !== null) return fromEventFirstStep;
  const fromCalls = findFirstModelCallInputTokens(modelCalls);
  if (fromCalls !== null) return fromCalls;
  return findFirstEventInputTokens(events) ?? 0;
}

const TOOL_ERROR_CATEGORY_RULES: ReadonlyArray<{ category: CliToolErrorCategory; pattern: RegExp }> = [
  { category: 'timeout', pattern: /\b(timed?\s*out|timeout|etimedout|deadline\s*exceeded)\b/i },
  { category: 'permission', pattern: /\b(permission|denied|forbidden|unauthoriz|eacces|eperm|not\s*permitted|not\s*allowed)\b/i },
  { category: 'not_found', pattern: /\b(not[\s_-]*found|enoent|no\s*such\s*file|does\s*not\s*exist|cannot\s*find|unknown\s*tool)\b/i },
  {
    category: 'validation',
    pattern: /\b(validation|invalid|schema|typeerror|syntax\s*error|malformed|missing\s*required|required\s*(field|argument|param)|regex)\b/i,
  },
  { category: 'execution', pattern: /\b(tool_execution_failed|exit\s*code|non-?zero|command\s*failed|execution\s*failed|spawn|runtime\s*error)\b/i },
];

function toValidTimestampMs(value: unknown): number | null {
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.getTime() : null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function resolveEventToolCallId(event: TraceEventEntity): string | null {
  if (typeof event.toolCallId === 'string' && event.toolCallId) return event.toolCallId;
  const payload = asRecord(event.payload);
  return payload && typeof payload.toolCallId === 'string' && payload.toolCallId ? payload.toolCallId : null;
}

const ERROR_TEXT_KEYS = ['errorCode', 'code', 'name', 'message', 'stderr'] as const;
const NESTED_ERROR_KEYS = ['error', 'output', 'result'] as const;

function pushTrimmedString(value: unknown, out: string[]): void {
  if (typeof value === 'string' && value.trim()) out.push(value);
}

function collectErrorFragments(value: unknown, out: string[]): void {
  if (typeof value === 'string') {
    pushTrimmedString(value, out);
    return;
  }
  const record = asRecord(value);
  if (!record) return;
  for (const key of ERROR_TEXT_KEYS) pushTrimmedString(record[key], out);
  for (const key of NESTED_ERROR_KEYS) {
    if (record[key] !== undefined) collectErrorFragments(record[key], out);
  }
}

function hasNonZeroExitCode(payload: Record<string, unknown> | null): boolean {
  if (!payload) return false;
  const candidates = [payload, asRecord(payload.output), asRecord(payload.result)];
  return candidates.some((record) => record !== null && typeof record.exitCode === 'number' && record.exitCode !== 0);
}

export function classifyToolFailureCategory(payload: unknown): CliToolErrorCategory {
  const record = asRecord(payload);
  const fragments: string[] = [];
  collectErrorFragments(record, fragments);
  const haystack = fragments.join(' ');
  for (const rule of TOOL_ERROR_CATEGORY_RULES) {
    if (rule.pattern.test(haystack)) return rule.category;
  }
  return hasNonZeroExitCode(record) ? 'execution' : 'other';
}

function isRetryEvent(event: TraceEventEntity): boolean {
  return event.type === 'model.continuation_handoff' || event.type === 'model.fallback';
}

function isFailedQualityGateEvent(event: TraceEventEntity): boolean {
  if (event.type !== 'step.quality_gate.result' && event.type !== 'quality_gate.result') return false;
  const payload = asRecord(event.payload);
  return payload?.approved === false || payload?.passed === false;
}

function isToolTerminalEvent(event: TraceEventEntity): boolean {
  return event.type === 'tool.call.completed' || event.type === 'tool.call.failed';
}

function resolveToolTimingDelta(startedAtByCallId: Map<string, number>, event: TraceEventEntity): number {
  const toolCallId = resolveEventToolCallId(event);
  const ts = toValidTimestampMs(event.occurredAt);
  if (!toolCallId || ts === null) return 0;
  if (event.type === 'tool.call.started') {
    if (!startedAtByCallId.has(toolCallId)) startedAtByCallId.set(toolCallId, ts);
    return 0;
  }
  if (!isToolTerminalEvent(event)) return 0;
  const startTs = startedAtByCallId.get(toolCallId);
  if (startTs === undefined || ts < startTs) return 0;
  startedAtByCallId.delete(toolCallId);
  return ts - startTs;
}

function computeToolExecDurationMs(events: TraceEventEntity[]): number {
  const startedAtByCallId = new Map<string, number>();
  let totalMs = 0;
  for (const event of events) {
    totalMs += resolveToolTimingDelta(startedAtByCallId, event);
  }
  return totalMs;
}

function countToolErrorsByCategory(events: TraceEventEntity[]): Partial<Record<CliToolErrorCategory, number>> {
  const counts: Partial<Record<CliToolErrorCategory, number>> = {};
  for (const event of events) {
    if (event.type !== 'tool.call.failed') continue;
    const category = classifyToolFailureCategory(event.payload);
    counts[category] = (counts[category] ?? 0) + 1;
  }
  return counts;
}

function countNonZeroCommandExits(events: readonly TraceEventEntity[]): number {
  let count = 0;
  for (const event of events) {
    if (event.type === 'tool.call.failed' && isNonZeroCommandExitPayload(event.payload)) {
      count += 1;
    }
  }
  return count;
}

export function computeTraceDiagnostics(
  events: TraceEventEntity[],
  traceDurationMs: number,
  wallDurationMs: number,
  toolErrorCount?: number,
): CliTraceDiagnostics {
  const safeTraceMs = Math.max(0, traceDurationMs);
  const safeWallMs = Math.max(0, wallDurationMs);
  const toolExecMs = computeToolExecDurationMs(events);
  const retryCount = events.filter(isRetryEvent).length;
  const reworkCount = events.filter(isFailedQualityGateEvent).length;
  const effectiveToolErrors = toolErrorCount ?? events.filter((event) => event.type === 'tool.call.failed').length;
  const commandExitNonZeroCount = countNonZeroCommandExits(events);
  return {
    bootAndTeardownMs: Math.max(0, safeWallMs - safeTraceMs),
    toolExecMs,
    llmWaitMs: Math.max(0, safeTraceMs - toolExecMs),
    retryCount,
    reworkCount,
    commandExitNonZeroCount,
    harnessErrorCount: Math.max(0, effectiveToolErrors - commandExitNonZeroCount),
    toolErrorsByCategory: countToolErrorsByCategory(events),
  };
}

function createEmptyTraceSummary(fallbackDurationMs: number): CliTraceSummary {
  const safeWallMs = Math.max(0, fallbackDurationMs);
  return {
    inputTokens: 0,
    cachedInputTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    totalTokens: 0,
    firstTurnInputTokens: 0,
    modelCallCount: 0,
    toolCallCount: 0,
    toolErrorCount: 0,
    hookMutationCount: 0,
    durationMs: safeWallMs,
    diagnostics: {
      bootAndTeardownMs: safeWallMs,
      toolExecMs: 0,
      llmWaitMs: 0,
      retryCount: 0,
      reworkCount: 0,
      commandExitNonZeroCount: 0,
      harnessErrorCount: 0,
      toolErrorsByCategory: {},
    },
  };
}

interface AggregatedSummaryTotals {
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  totalTokens: number;
  modelCallCount: number;
  toolCallCount: number;
  toolErrorCount: number;
  hookMutationCount: number;
}

function sumExportedTotals(exportsList: readonly FullExecutionExport[]): AggregatedSummaryTotals {
  const totals: AggregatedSummaryTotals = {
    inputTokens: 0,
    cachedInputTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    totalTokens: 0,
    modelCallCount: 0,
    toolCallCount: 0,
    toolErrorCount: 0,
    hookMutationCount: 0,
  };
  for (const entry of exportsList) {
    totals.inputTokens += entry.summary.inputTokens;
    totals.cachedInputTokens += entry.summary.cachedInputTokens;
    totals.outputTokens += entry.summary.outputTokens;
    totals.reasoningTokens += entry.summary.reasoningTokens;
    totals.totalTokens += entry.summary.totalTokens;
    totals.modelCallCount += entry.summary.modelCallCount;
    totals.toolCallCount += entry.summary.toolCallCount;
    totals.toolErrorCount += entry.summary.toolErrorCount;
    totals.hookMutationCount += entry.summary.hookMutationCount;
  }
  return totals;
}

function mergeToolErrorCounts(target: Partial<Record<CliToolErrorCategory, number>>, source: Partial<Record<CliToolErrorCategory, number>>): void {
  for (const [category, count] of Object.entries(source) as Array<[CliToolErrorCategory, number | undefined]>) {
    if (count) target[category] = (target[category] ?? 0) + count;
  }
}

function resolveFirstTurnInputTokens(exported: FullExecutionExport | null, childExports: readonly FullExecutionExport[]): number {
  const fromParent = exported ? computeFirstTurnInputTokens(exported.modelCalls, exported.events) : 0;
  if (fromParent > 0) return fromParent;
  for (const child of childExports) {
    const fromChild = computeFirstTurnInputTokens(child.modelCalls, child.events);
    if (fromChild > 0) return fromChild;
  }
  return 0;
}

function aggregateTraceDiagnostics(
  exported: FullExecutionExport | null,
  childExports: readonly FullExecutionExport[],
  traceDurationMs: number,
  wallDurationMs: number,
): CliTraceDiagnostics {
  if (exported && childExports.length === 0) {
    return computeTraceDiagnostics(exported.events, traceDurationMs, wallDurationMs, exported.summary.toolErrorCount);
  }
  const allExports = exported ? [exported, ...childExports] : [...childExports];
  const safeTraceMs = Math.max(0, traceDurationMs);
  const safeWallMs = Math.max(0, wallDurationMs);
  const boundMs = safeWallMs > 0 ? safeWallMs : safeTraceMs;
  const toolErrorsByCategory: Partial<Record<CliToolErrorCategory, number>> = {};
  let totalToolExecMs = 0;
  let totalLlmWaitMs = 0;
  let retryCount = 0;
  let reworkCount = 0;
  let commandExitNonZeroCount = 0;
  let totalToolErrorCount = 0;

  for (const entry of allExports) {
    const entryDurationMs = entry === exported ? safeTraceMs : Math.max(0, entry.summary.durationMs);
    const entryDiag = computeTraceDiagnostics(entry.events, entryDurationMs, entryDurationMs, entry.summary.toolErrorCount);
    totalToolExecMs += entryDiag.toolExecMs;
    totalLlmWaitMs += entryDiag.llmWaitMs;
    retryCount += entryDiag.retryCount;
    reworkCount += entryDiag.reworkCount;
    commandExitNonZeroCount += entryDiag.commandExitNonZeroCount;
    totalToolErrorCount += entry.summary.toolErrorCount;
    mergeToolErrorCounts(toolErrorsByCategory, entryDiag.toolErrorsByCategory);
  }

  return {
    bootAndTeardownMs: Math.max(0, safeWallMs - safeTraceMs),
    toolExecMs: Math.min(boundMs, totalToolExecMs),
    llmWaitMs: Math.min(boundMs, totalLlmWaitMs),
    retryCount,
    reworkCount,
    commandExitNonZeroCount,
    harnessErrorCount: Math.max(0, totalToolErrorCount - commandExitNonZeroCount),
    toolErrorsByCategory,
  };
}

export function buildChildTraceSummaries(childExports: readonly FullExecutionExport[]): CliChildTraceSummary[] {
  return childExports.map((child) => ({
    traceId: child.execution.id,
    taskId: child.execution.taskId ?? null,
    agencyId: child.execution.agencyId ?? null,
    status: child.execution.status,
    inputTokens: child.summary.inputTokens,
    cachedInputTokens: child.summary.cachedInputTokens,
    outputTokens: child.summary.outputTokens,
    reasoningTokens: child.summary.reasoningTokens,
    modelCallCount: child.summary.modelCallCount,
    toolCallCount: child.summary.toolCallCount,
    toolErrorCount: child.summary.toolErrorCount,
    reworkCount: child.events.filter(isFailedQualityGateEvent).length,
    durationMs: child.summary.durationMs,
  }));
}

export function buildRunTraceSummary(
  exported: FullExecutionExport | null,
  fallbackDurationMs: number,
  childExports: FullExecutionExport[] = [],
): CliTraceSummary {
  if (!exported && childExports.length === 0) return createEmptyTraceSummary(fallbackDurationMs);
  const allExports = exported ? [exported, ...childExports] : childExports;
  const traceDurationMs = exported && exported.summary.durationMs > 0 ? exported.summary.durationMs : fallbackDurationMs;
  return {
    ...sumExportedTotals(allExports),
    firstTurnInputTokens: resolveFirstTurnInputTokens(exported, childExports),
    durationMs: traceDurationMs,
    diagnostics: aggregateTraceDiagnostics(exported, childExports, traceDurationMs, fallbackDurationMs),
  };
}

function getTraceRepository(app: INestApplicationContext): Repository<ExecutionTraceEntity> | null {
  const dataSource = app.get(DataSource, { strict: false });
  return dataSource ? dataSource.getRepository(ExecutionTraceEntity) : null;
}

function getTraceService(app: INestApplicationContext): ExecutionTraceService | null {
  try {
    return app.get(ExecutionTraceService, { strict: false }) ?? null;
  } catch {
    return null;
  }
}

export async function collectChildExecutionExports(
  app: INestApplicationContext,
  params: { projectId: string; parentTraceId: string | null; startedAtMs: number },
): Promise<FullExecutionExport[]> {
  const traces = getTraceRepository(app);
  if (!traces) return [];
  const traceService = getTraceService(app);
  if (!traceService) return [];

  const where: FindOptionsWhere<ExecutionTraceEntity> = {
    projectId: params.projectId,
    createdAt: MoreThanOrEqual(new Date(params.startedAtMs - 1_000)),
    ...(params.parentTraceId ? { id: Not(params.parentTraceId) } : {}),
  };
  const children = await traces.find({ where, order: { createdAt: 'ASC' } }).catch(() => []);
  const exportsList: FullExecutionExport[] = [];
  for (const child of children) {
    const exported = await traceService.exportFullExecution(child.id).catch(() => null);
    if (exported) exportsList.push(exported);
  }
  return exportsList;
}

async function findLatestTraceId(traces: Repository<ExecutionTraceEntity>, where: FindOptionsWhere<ExecutionTraceEntity>): Promise<string | null> {
  const found = await traces.findOne({ where, order: { createdAt: 'DESC' } });
  return found ? found.id : null;
}

export async function resolveConversationTraceId(app: INestApplicationContext, runId: string, conversationId: string): Promise<string | null> {
  const traces = getTraceRepository(app);
  if (!traces) return null;
  const byRun = await findLatestTraceId(traces, { generationRunId: runId });
  if (byRun) return byRun;
  return findLatestTraceId(traces, { conversationId });
}

export async function resolveTaskTraceId(app: INestApplicationContext, taskId: string, debugTraceId?: string | null): Promise<string | null> {
  if (debugTraceId) return debugTraceId;
  const traces = getTraceRepository(app);
  if (!traces) return null;
  return findLatestTraceId(traces, { taskId });
}

function extractErrorObjectMessage(value: unknown): string | null {
  const record = asRecord(value);
  if (!record) return null;
  return typeof record.message === 'string' ? record.message : null;
}

function safeJsonErrorString(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export function formatRunError(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value instanceof Error) return value.message;
  return extractErrorObjectMessage(value) ?? safeJsonErrorString(value);
}
