import type { CanonicalTrace } from '../../suites/stateful/runner';
import type { BridgeStats } from '../gemini-protocol-bridge';
import { EMPTY_SELF_AUTHORING, type ParsedHarnessMetrics, type SpawnOutcome } from './types';

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function asNonNegativeInt(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : 0;
}

function parseTimestamp(value: unknown): number | null {
  if (typeof value !== 'string' || value.length === 0) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function finishToolEvent(callId: string, ts: number, startTimes: Map<string, number>): number {
  const started = startTimes.get(callId);
  startTimes.delete(callId);
  return started !== undefined && ts >= started ? ts - started : 0;
}

function recordToolEventDuration(event: Record<string, unknown>, startTimes: Map<string, number>): number {
  const callId = typeof event.toolCallId === 'string' ? event.toolCallId : '';
  const ts = parseTimestamp(event.occurredAt);
  if (!callId || ts === null) return 0;
  if (event.type === 'tool.call.started') {
    startTimes.set(callId, ts);
    return 0;
  }
  if (event.type === 'tool.call.completed' || event.type === 'tool.call.failed') {
    return finishToolEvent(callId, ts, startTimes);
  }
  return 0;
}

function sumLilkaToolExecMs(events: readonly Record<string, unknown>[]): number {
  const startTimes = new Map<string, number>();
  let total = 0;
  for (const event of events) {
    total += recordToolEventDuration(event, startTimes);
  }
  return total;
}

function sumModelCallSpanMs(modelCalls: readonly Record<string, unknown>[]): number {
  let span = 0;
  for (const call of modelCalls) {
    const sent = parseTimestamp(call.sentAt);
    const done = parseTimestamp(call.completedAt) ?? parseTimestamp(call.failedAt) ?? parseTimestamp(call.lastResponsePartAt);
    if (sent !== null && done !== null && done >= sent) span += done - sent;
  }
  return span;
}

export function computeLilkaTimings(
  trace: CanonicalTrace | null,
  processStartedAtMs: number,
  wallDurationMs: number,
): { bootMs: number; llmWaitMs: number; toolExecMs: number } {
  if (!trace) return { bootMs: 0, llmWaitMs: 0, toolExecMs: 0 };
  const modelCalls = Array.isArray(trace.modelCalls) ? (trace.modelCalls as Array<Record<string, unknown>>) : [];
  const events = Array.isArray(trace.events) ? (trace.events as Array<Record<string, unknown>>) : [];
  const toolExecMs = sumLilkaToolExecMs(events);

  const firstSentMs = modelCalls.length > 0 ? parseTimestamp(modelCalls[0].sentAt) : null;
  const rawBoot = firstSentMs !== null ? firstSentMs - processStartedAtMs : wallDurationMs - trace.durationMs;
  const bootMs = Math.max(0, Math.min(wallDurationMs, Math.round(rawBoot)));
  const llmWaitMs = Math.max(0, Math.round(sumModelCallSpanMs(modelCalls) - toolExecMs));
  return { bootMs, llmWaitMs, toolExecMs: Math.round(toolExecMs) };
}

function countStdoutToolErrors(stdout: string): number {
  let count = 0;
  for (const line of stdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) continue;
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      if (parsed.is_error === true || parsed.type === 'error' || parsed.status === 'error') {
        count += 1;
      }
    } catch {
      // Ignore non-JSON lines
    }
  }
  return count;
}

const ZERO_TRACE_SUMMARY = {
  inputTokens: 0,
  cachedInputTokens: 0,
  outputTokens: 0,
  reasoningTokens: 0,
  firstTurnInputTokens: 0,
  modelCallCount: 0,
  toolCallCount: 0,
  toolErrorCount: 0,
  hookMutationCount: 0,
};

function resolveLilkaError(trace: CanonicalTrace | null, outcome: SpawnOutcome): string | null {
  if (outcome.timedOut) return `Timed out after ${outcome.durationMs}ms`;
  if (trace?.error) return trace.error;
  if (outcome.exitCode !== 0) return outcome.stderr.slice(0, 500) || null;
  return null;
}

export function resolveProcessError(outcome: SpawnOutcome): string | null {
  if (outcome.timedOut) return `Timed out after ${outcome.durationMs}ms`;
  if (outcome.exitCode === 0) return null;
  const detail = (outcome.stderr.trim() || outcome.stdout.trim()).slice(0, 500);
  return detail || `Exited with code ${outcome.exitCode}`;
}

function extractTraceDiagnostics(trace: CanonicalTrace | null): {
  retryCount: number;
  reworkCount: number;
  errorCategories: Record<string, number>;
} {
  const diagnostics = trace?.summary?.diagnostics;
  if (!diagnostics) return { retryCount: 0, reworkCount: 0, errorCategories: {} };
  return {
    retryCount: diagnostics.retryCount ?? 0,
    reworkCount: diagnostics.reworkCount ?? 0,
    errorCategories: diagnostics.toolErrorsByCategory ?? {},
  };
}

export function buildMetricsFromLilkaTrace(trace: CanonicalTrace | null, outcome: SpawnOutcome): ParsedHarnessMetrics {
  const timings = computeLilkaTimings(trace, outcome.startedAtMs, outcome.durationMs);
  const summary = trace?.summary ?? ZERO_TRACE_SUMMARY;
  const selfAuthoring = trace?.selfAuthoring ?? EMPTY_SELF_AUTHORING;
  const agentClaimedSuccess = trace ? trace.exitCode === 0 || trace.status === 'completed' : outcome.exitCode === 0;
  return {
    agentClaimedSuccess,
    ...timings,
    ...extractTraceDiagnostics(trace),
    inputTokens: summary.inputTokens,
    cachedInputTokens: summary.cachedInputTokens,
    outputTokens: summary.outputTokens,
    reasoningTokens: summary.reasoningTokens,
    firstTurnInputTokens: summary.firstTurnInputTokens,
    modelCallCount: summary.modelCallCount,
    toolCallCount: summary.toolCallCount,
    toolErrorCount: summary.toolErrorCount,
    hookMutationCount: summary.hookMutationCount,
    selfAuthoring,
    error: resolveLilkaError(trace, outcome),
  };
}

export function buildMetricsFromBridgeStats(stats: BridgeStats, outcome: SpawnOutcome): ParsedHarnessMetrics {
  const rawBoot = stats.firstRequestAtMs !== null ? stats.firstRequestAtMs - outcome.startedAtMs : outcome.durationMs;
  const bootMs = Math.max(0, Math.min(outcome.durationMs, rawBoot));
  const llmWaitMs = stats.totalLlmMs;
  const toolExecMs = Math.max(0, outcome.durationMs - bootMs - llmWaitMs);
  const bridgeErr = stats.errors.length > 0 ? stats.errors[stats.errors.length - 1] : null;
  return {
    agentClaimedSuccess: !outcome.timedOut && outcome.exitCode === 0,
    bootMs,
    llmWaitMs,
    toolExecMs,
    inputTokens: stats.inputTokens,
    cachedInputTokens: stats.cachedInputTokens,
    outputTokens: stats.outputTokens,
    reasoningTokens: stats.reasoningTokens,
    firstTurnInputTokens: stats.firstTurnInputTokens,
    modelCallCount: stats.requestCount,
    toolCallCount: stats.toolCallCount,
    toolErrorCount: countStdoutToolErrors(outcome.stdout),
    hookMutationCount: 0,
    retryCount: 0,
    reworkCount: 0,
    errorCategories: {},
    selfAuthoring: EMPTY_SELF_AUTHORING,
    error: resolveProcessError(outcome) ?? bridgeErr,
  };
}

function parseJsonObjectFromStdout(stdout: string): Record<string, unknown> | null {
  const trimmed = stdout.trim();
  if (!trimmed) return null;
  try {
    return asRecord(JSON.parse(trimmed));
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start < 0 || end <= start) return null;
    try {
      return asRecord(JSON.parse(trimmed.slice(start, end + 1)));
    } catch {
      return null;
    }
  }
}

interface GeminiCliModelTotals {
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  modelCallCount: number;
  llmWaitMs: number;
  apiErrorCount: number;
}

function aggregateGeminiCliModels(modelsRecord: Record<string, unknown>): GeminiCliModelTotals {
  const totals: GeminiCliModelTotals = {
    inputTokens: 0,
    cachedInputTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    modelCallCount: 0,
    llmWaitMs: 0,
    apiErrorCount: 0,
  };
  for (const entryRaw of Object.values(modelsRecord)) {
    const entry = asRecord(entryRaw);
    const api = asRecord(entry.api);
    const tokens = asRecord(entry.tokens);
    const cached = asNonNegativeInt(tokens.cached);
    const prompt = asNonNegativeInt(tokens.prompt) || asNonNegativeInt(tokens.input) + cached;
    const candidates = asNonNegativeInt(tokens.candidates);
    const thoughts = asNonNegativeInt(tokens.thoughts);

    totals.inputTokens += prompt;
    totals.cachedInputTokens += cached;
    totals.outputTokens += candidates + thoughts;
    totals.reasoningTokens += thoughts;
    totals.modelCallCount += asNonNegativeInt(api.totalRequests);
    totals.llmWaitMs += asNonNegativeInt(api.totalLatencyMs);
    totals.apiErrorCount += asNonNegativeInt(api.totalErrors);
  }
  return totals;
}

function extractGeminiCliError(parsed: Record<string, unknown> | null, outcome: SpawnOutcome): string | null {
  const errObj = asRecord(parsed?.error);
  if (typeof errObj.message === 'string' && errObj.message.trim().length > 0) {
    return errObj.message.trim();
  }
  return resolveProcessError(outcome);
}

export function buildMetricsFromGeminiCliOutput(outcome: SpawnOutcome): ParsedHarnessMetrics {
  const parsed = parseJsonObjectFromStdout(outcome.stdout);
  const stats = asRecord(parsed?.stats);
  const modelTotals = aggregateGeminiCliModels(asRecord(stats.models));
  const tools = asRecord(stats.tools);
  const toolExecMs = asNonNegativeInt(tools.totalDurationMs);
  const bootMs = Math.max(0, outcome.durationMs - modelTotals.llmWaitMs - toolExecMs);
  const firstTurnInputTokens = modelTotals.modelCallCount === 1 ? modelTotals.inputTokens : 0;

  return {
    agentClaimedSuccess: !outcome.timedOut && outcome.exitCode === 0 && !parsed?.error,
    bootMs,
    llmWaitMs: modelTotals.llmWaitMs,
    toolExecMs,
    inputTokens: modelTotals.inputTokens,
    cachedInputTokens: modelTotals.cachedInputTokens,
    outputTokens: modelTotals.outputTokens,
    reasoningTokens: modelTotals.reasoningTokens,
    firstTurnInputTokens,
    modelCallCount: modelTotals.modelCallCount,
    toolCallCount: asNonNegativeInt(tools.totalCalls),
    toolErrorCount: asNonNegativeInt(tools.totalFail),
    hookMutationCount: 0,
    retryCount: modelTotals.apiErrorCount,
    reworkCount: 0,
    errorCategories: {},
    selfAuthoring: EMPTY_SELF_AUTHORING,
    error: extractGeminiCliError(parsed, outcome),
  };
}
