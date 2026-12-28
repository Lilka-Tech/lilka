import { createHash } from 'node:crypto';
import { isExecuteToolsCodeModeInput } from '@/server/lilka/tools/outbound/adapters/discovery-tool-set.builder';
import { toolExecutionFailureCode } from '@/server/shared/helpers/tool-execution-outcome';

export const DEFAULT_LOOP_WARNING_THRESHOLD = 3;
export const DEFAULT_ERROR_WARNING_THRESHOLD = 4;
export const DEFAULT_CIRCUIT_BREAKER_THRESHOLD = 6;
export const DEFAULT_STOP_THRESHOLD = 8;
export const DEFAULT_CYCLE_WARNING_THRESHOLD = 3;
export const DEFAULT_CYCLE_CIRCUIT_BREAKER_THRESHOLD = 5;
export const DEFAULT_CYCLE_STOP_THRESHOLD = 7;

const MAX_HISTORY_ENTRIES = 40;
const CYCLE_PERIODS = [2, 3, 4] as const;
const STAGNATION_WARN_WINDOW = 20;
const STAGNATION_WARN_MAX_UNIQUE_CALLS = 4;
const STAGNATION_WARN_MIN_REPEATED_PAIRS = 14;
const STAGNATION_STOP_WINDOW = 32;
const STAGNATION_STOP_MIN_REPEATED_PAIRS = 26;

const MUTATING_TOOL_NAMES = new Set([
  'file_write',
  'file_create',
  'file_append',
  'file_replace_text',
  'file_edit_range',
  'file_delete',
  'ast_edit',
  'send_task',
  'write_file',
  'edit_file',
  'delete_file',
]);
const MUTATING_TOOL_PREFIXES = ['create_', 'update_', 'delete_', 'write_', 'edit_', 'patch_', 'apply_', 'save_', 'remove_'] as const;
const CODE_MODE_MUTATING_CALL_RE =
  /\btools\.(?:file_write|file_create|file_append|file_replace_text|file_edit_range|file_delete|ast_edit|send_task|(?:create|update|delete|write|edit|patch|apply|save|remove)_[a-z0-9_]+)\b/i;

const TMP_CODE_MODE_PATH_RE = /\/(?:tmp|var\/folders\/[^\s'"]+)\/lilka-code-mode-[A-Za-z0-9_-]+/g;
const UUID_RE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const ISO_TIMESTAMP_RE = /\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})\b/g;

export type ToolLoopGuardOptions = {
  warningThreshold?: number;
  errorWarningThreshold?: number;
  circuitBreakerThreshold?: number;
  stopThreshold?: number;
  cycleWarningThreshold?: number;
  cycleCircuitBreakerThreshold?: number;
  cycleStopThreshold?: number;
};

export type ToolLoopStopReason = 'identical_call_loop' | 'identical_error_loop' | 'cycle_loop' | 'stagnation_loop';

export type ToolLoopGuardDiagnostics = {
  totalCalls: number;
  maxIdenticalCallStreak: number;
  maxIdenticalErrorStreak: number;
  level1Warnings: number;
  level2ShortCircuits: number;
  stopped: boolean;
  stopReason: ToolLoopStopReason | null;
  lastTriggeredTool: string | null;
};

export type ToolLoopCircuitBreakerOutput = {
  success: false;
  code: 'TOOL_LOOP_CIRCUIT_BREAKER';
  error: string;
  loopGuardWarning: string;
  loopGuard: {
    level: 2;
    toolName: string;
    consecutiveCalls: number;
    cycleLength?: number;
    shortCircuited: true;
    stopped: boolean;
  };
};

export type ToolLoopBeforeDecision =
  | { action: 'allow' }
  | {
      action: 'short-circuit';
      output: ToolLoopCircuitBreakerOutput;
      shouldStop: boolean;
    };

export type ToolLoopAfterDecision = {
  output: unknown;
  warned: boolean;
  warning?: string;
  shouldStop: boolean;
};

export type ToolLoopErrorDecision = {
  warned: boolean;
  warning?: string;
  shouldStop: boolean;
};

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function readNonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function serializeCanonicalPrimitive(value: unknown): string | null {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') return Number.isFinite(value) ? JSON.stringify(value) : 'null';
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'bigint') return JSON.stringify(value.toString());
  return null;
}

function serializeCanonicalObject(value: object, ancestors: WeakSet<object>): string {
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (ancestors.has(value)) return '"[Circular]"';
  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      return `[${value.map((item) => serializeCanonical(item, ancestors)).join(',')}]`;
    }
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, entryValue]) => entryValue !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entryValue]) => `${JSON.stringify(key)}:${serializeCanonical(entryValue, ancestors)}`);
    return `{${entries.join(',')}}`;
  } finally {
    ancestors.delete(value);
  }
}

function serializeCanonical(value: unknown, ancestors: WeakSet<object>): string {
  const primitive = serializeCanonicalPrimitive(value);
  if (primitive !== null) return primitive;
  return typeof value === 'object' && value !== null ? serializeCanonicalObject(value, ancestors) : 'null';
}

/** Produces a deterministic JSON string independent of object key insertion order. */
export function canonicalJson(value: unknown): string {
  return serializeCanonical(value, new WeakSet<object>());
}

const EXECUTE_TOOL_ARG_KEYS = ['args', 'arguments', 'parameters'] as const;

function extractExecuteToolInnerArgs(args: Record<string, unknown>): Record<string, unknown> {
  for (const key of EXECUTE_TOOL_ARG_KEYS) {
    const candidate = args[key];
    if (isPlainRecord(candidate)) return candidate;
  }
  const { name: _name, args: _args, arguments: _arguments, parameters: _parameters, blocking: _blocking, code_mode: _codeMode, ...rest } = args;
  return rest;
}

function isCodeModeExecuteToolsArgs(args: Record<string, unknown>): boolean {
  return isExecuteToolsCodeModeInput(args);
}

type NormalizedToolCall = { effectiveTool: string; displayTool: string; normalizedArgs: unknown };

function normalizeWrappedToolCall(wrapperName: string, args: Record<string, unknown>): NormalizedToolCall | null {
  const innerName = readNonEmptyString(args.name);
  if (!innerName) return null;
  return {
    effectiveTool: `${wrapperName}:${innerName}`,
    displayTool: `${wrapperName} (${innerName})`,
    normalizedArgs: extractExecuteToolInnerArgs(args),
  };
}

function normalizeExecuteToolsCall(args: Record<string, unknown>): NormalizedToolCall | null {
  if (isCodeModeExecuteToolsArgs(args)) {
    return {
      effectiveTool: 'execute_tools:code_mode',
      displayTool: 'execute_tools (code_mode)',
      normalizedArgs: { code: args.code, timeoutMs: args.timeoutMs },
    };
  }
  return normalizeWrappedToolCall('execute_tools', args);
}

function normalizeDispatchToolCall(toolName: string, args: Record<string, unknown>): NormalizedToolCall | null {
  if (toolName === 'execute_tools') return normalizeExecuteToolsCall(args);
  if (toolName === 'execute_tool') return normalizeWrappedToolCall('execute_tool', args);
  return null;
}

function normalizeCallForFingerprint(toolName: string, args: unknown): NormalizedToolCall {
  const normalized = isPlainRecord(args) ? normalizeDispatchToolCall(toolName, args) : null;
  if (normalized) return normalized;
  return { effectiveTool: toolName, displayTool: toolName, normalizedArgs: args ?? {} };
}

/** Deterministic fingerprint for a `(toolName, args)` invocation. */
export function fingerprintToolCall(toolName: string, args: unknown): string {
  const { effectiveTool, normalizedArgs } = normalizeCallForFingerprint(toolName, args);
  return sha256(`${effectiveTool}:${canonicalJson(normalizedArgs)}`);
}

function normalizeErrorText(raw: string): string {
  return raw
    .replace(TMP_CODE_MODE_PATH_RE, '/tmp/lilka-code-mode-<tmp>')
    .replace(UUID_RE, '<uuid>')
    .replace(ISO_TIMESTAMP_RE, '<timestamp>')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .slice(0, 300);
}

function readRecordErrorDetail(record: Record<string, unknown>): string | null {
  const direct = readNonEmptyString(record.error);
  if (direct) return direct;
  if (isPlainRecord(record.error)) {
    const nested = readNonEmptyString(record.error.message);
    if (nested) return nested;
  }
  return readNonEmptyString(record.stderr) ?? readNonEmptyString(record.message);
}

function extractErrorTextFromRecord(record: Record<string, unknown>): string | null {
  const failureCode = toolExecutionFailureCode(record);
  const hasExplicitError = Boolean(readNonEmptyString(record.error) || (isPlainRecord(record.error) && readNonEmptyString(record.error.message)));
  if (!failureCode && !hasExplicitError) return null;

  const detail = readRecordErrorDetail(record);
  const exitCode = typeof record.exitCode === 'number' && record.exitCode !== 0 ? `exitCode=${record.exitCode}` : null;
  const parts = [failureCode, detail, exitCode].filter((part): part is string => Boolean(part));
  return parts.length > 0 ? parts.join(' | ') : (failureCode ?? 'tool_error');
}

/** Extracts a stable normalized error signature if the tool threw or returned an error payload. */
export function extractNormalizedErrorSignature(toolName: string, outputOrError: unknown, isThrownError = false): string | null {
  const { effectiveTool } = normalizeCallForFingerprint(toolName, {});
  if (isThrownError) {
    const raw = outputOrError instanceof Error ? outputOrError.message : typeof outputOrError === 'string' ? outputOrError : canonicalJson(outputOrError);
    return sha256(`${effectiveTool}:err:${normalizeErrorText(raw || 'unknown_error')}`);
  }
  if (typeof outputOrError === 'string') {
    const trimmed = outputOrError.trim();
    if (/^(?:error|execution error|validation error|permission denied):/i.test(trimmed)) {
      return sha256(`${effectiveTool}:err:${normalizeErrorText(trimmed)}`);
    }
    return null;
  }
  if (isPlainRecord(outputOrError)) {
    const text = extractErrorTextFromRecord(outputOrError);
    if (text) return sha256(`${effectiveTool}:err:${normalizeErrorText(text)}`);
  }
  return null;
}

function fingerprintOutput(output: unknown): string {
  return sha256(canonicalJson(output));
}

/** Attaches a structured `loopGuardWarning` field to a tool output without mutating the original value. */
export function attachLoopGuardWarning(output: unknown, warning: string): unknown {
  if (isPlainRecord(output)) {
    return { ...output, loopGuardWarning: warning };
  }
  return { output, loopGuardWarning: warning };
}

function buildSteerWarning(displayTool: string, reason: 'identical_call' | 'identical_error', streak: number): string {
  if (reason === 'identical_call') {
    return (
      `You invoked ${displayTool} ${streak} times consecutively with identical arguments and received no new progress. ` +
      'Stop repeating the same call: inspect available tools or schemas with list_tools / search_tools({ query, include_schema: true }), adjust the arguments, or change strategy.'
    );
  }
  return (
    `${displayTool} failed ${streak} times consecutively with the same error signature. ` +
    'Stop repeating the failing pattern: inspect available tools or schemas with list_tools / search_tools({ query, include_schema: true }), check the root cause, or switch to a different approach.'
  );
}

function buildCircuitBreakerOutput(displayTool: string, consecutiveCalls: number, stopped: boolean): ToolLoopCircuitBreakerOutput {
  const warning = stopped
    ? `Circuit breaker terminated ${displayTool} after ${consecutiveCalls} consecutive identical calls. Generation is stopping cleanly to prevent a runaway loop.`
    : `Circuit breaker blocked re-execution of ${displayTool} after ${consecutiveCalls} consecutive identical calls. Do not repeat these arguments — inspect the schema via list_tools / search_tools or switch strategy immediately.`;
  return {
    success: false,
    code: 'TOOL_LOOP_CIRCUIT_BREAKER',
    error: warning,
    loopGuardWarning: warning,
    loopGuard: {
      level: 2,
      toolName: displayTool,
      consecutiveCalls,
      shortCircuited: true,
      stopped,
    },
  };
}

function isMutatingToolName(name: string): boolean {
  const normalized = name.trim().toLowerCase();
  return MUTATING_TOOL_NAMES.has(normalized) || MUTATING_TOOL_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

function isMutatingExecuteToolsArgs(args: Record<string, unknown>): boolean {
  if (isCodeModeExecuteToolsArgs(args)) {
    return typeof args.code === 'string' && CODE_MODE_MUTATING_CALL_RE.test(args.code);
  }
  const innerName = readNonEmptyString(args.name);
  return innerName ? isMutatingToolName(innerName) : false;
}

/** Returns true when a tool invocation performs workspace/state mutations (including execute_tools wrappers). */
export function isMutatingToolCall(toolName: string, args: unknown): boolean {
  if (isPlainRecord(args) && (toolName === 'execute_tools' || toolName === 'execute_tool')) {
    return isMutatingExecuteToolsArgs(args);
  }
  return isMutatingToolName(toolName);
}

type CompletedCallRecord = {
  readonly callFp: string;
  readonly outputFp: string;
  readonly isMutating: boolean;
};

type CycleMatch = {
  readonly period: number;
  readonly cycles: number;
  readonly expectedOutputFp: string;
};

type WindowStats = {
  readonly uniqueCallCount: number;
  readonly repeatedPairCount: number;
  readonly hasMutating: boolean;
};

function hasDistinctStrings(values: readonly string[]): boolean {
  return new Set(values).size >= 2;
}

function matchesCompletedChunk(history: readonly CompletedCallRecord[], baseStart: number, chunkStart: number, period: number): boolean {
  for (let offset = 0; offset < period; offset += 1) {
    const base = history[baseStart + offset];
    const target = history[chunkStart + offset];
    if (target.callFp !== base.callFp || target.outputFp !== base.outputFp) return false;
  }
  return true;
}

function countCompletedCyclesForPeriod(history: readonly CompletedCallRecord[], period: number): CycleMatch | null {
  if (history.length < period * 2) return null;
  const baseStart = history.length - period;
  const patternCalls = history.slice(baseStart).map((entry) => entry.callFp);
  if (!hasDistinctStrings(patternCalls)) return null;

  let cycles = 1;
  while (history.length - (cycles + 1) * period >= 0) {
    const chunkStart = history.length - (cycles + 1) * period;
    if (!matchesCompletedChunk(history, baseStart, chunkStart, period)) break;
    cycles += 1;
  }
  return cycles >= 2 ? { period, cycles, expectedOutputFp: history[history.length - 1].outputFp } : null;
}

function detectCompletedCycle(history: readonly CompletedCallRecord[]): CycleMatch | null {
  let best: CycleMatch | null = null;
  for (const period of CYCLE_PERIODS) {
    const match = countCompletedCyclesForPeriod(history, period);
    if (match && (!best || match.cycles > best.cycles)) best = match;
  }
  return best;
}

function matchesPendingChunk(
  history: readonly CompletedCallRecord[],
  chunkStart: number,
  patternCalls: readonly string[],
  refOutputs: readonly string[],
): boolean {
  for (let offset = 0; offset < patternCalls.length; offset += 1) {
    const entry = history[chunkStart + offset];
    if (entry.callFp !== patternCalls[offset] || entry.outputFp !== refOutputs[offset]) return false;
  }
  return true;
}

function countPendingCyclesForPeriod(history: readonly CompletedCallRecord[], pendingCallFp: string, period: number): CycleMatch | null {
  const virtualLen = history.length + 1;
  if (virtualLen < period * 2) return null;
  const tailStart = history.length - (period - 1);
  const patternCalls = [...history.slice(tailStart).map((entry) => entry.callFp), pendingCallFp];
  if (!hasDistinctStrings(patternCalls)) return null;

  const expectedOutputFp = history[history.length - period].outputFp;
  const refOutputs = [...history.slice(tailStart).map((entry) => entry.outputFp), expectedOutputFp];

  let cycles = 1;
  while (virtualLen - (cycles + 1) * period >= 0) {
    const chunkStart = virtualLen - (cycles + 1) * period;
    if (!matchesPendingChunk(history, chunkStart, patternCalls, refOutputs)) break;
    cycles += 1;
  }
  return cycles >= 2 ? { period, cycles, expectedOutputFp } : null;
}

function detectPendingCycle(history: readonly CompletedCallRecord[], pendingCallFp: string): CycleMatch | null {
  let best: CycleMatch | null = null;
  for (const period of CYCLE_PERIODS) {
    const match = countPendingCyclesForPeriod(history, pendingCallFp, period);
    if (match && (!best || match.cycles > best.cycles)) best = match;
  }
  return best;
}

function computeWindowStats(window: readonly CompletedCallRecord[]): WindowStats {
  const uniqueCalls = new Set<string>();
  const uniquePairs = new Set<string>();
  let hasMutating = false;
  for (const entry of window) {
    uniqueCalls.add(entry.callFp);
    uniquePairs.add(`${entry.callFp}:${entry.outputFp}`);
    if (entry.isMutating) hasMutating = true;
  }
  return {
    uniqueCallCount: uniqueCalls.size,
    repeatedPairCount: window.length - uniquePairs.size,
    hasMutating,
  };
}

function evaluateStagnation(history: readonly CompletedCallRecord[]): 'stop' | 'warn' | null {
  if (history.length >= STAGNATION_STOP_WINDOW) {
    const stopStats = computeWindowStats(history.slice(-STAGNATION_STOP_WINDOW));
    if (!stopStats.hasMutating && stopStats.repeatedPairCount >= STAGNATION_STOP_MIN_REPEATED_PAIRS) {
      return 'stop';
    }
  }
  if (history.length >= STAGNATION_WARN_WINDOW) {
    const warnStats = computeWindowStats(history.slice(-STAGNATION_WARN_WINDOW));
    if (
      !warnStats.hasMutating &&
      warnStats.uniqueCallCount <= STAGNATION_WARN_MAX_UNIQUE_CALLS &&
      warnStats.repeatedPairCount >= STAGNATION_WARN_MIN_REPEATED_PAIRS
    ) {
      return 'warn';
    }
  }
  return null;
}

function buildCycleSteerWarning(displayTool: string, period: number, cycles: number): string {
  return (
    `Detected a repeating ${period}-step tool loop ending at ${displayTool} (${cycles} full identical cycles with no new output). ` +
    'Stop oscillating between the same calls: make a concrete edit, inspect different evidence, or switch strategy.'
  );
}

function buildCycleCircuitBreakerOutput(displayTool: string, period: number, cycles: number, stopped: boolean): ToolLoopCircuitBreakerOutput {
  const warning = stopped
    ? `Circuit breaker terminated a ${period}-step repeating loop at ${displayTool} after ${cycles} identical cycles. Generation is stopping cleanly to prevent a runaway loop.`
    : `Circuit breaker blocked re-execution of ${displayTool} after ${cycles} identical ${period}-step cycles. Stop repeating this cycle and change approach immediately.`;
  return {
    success: false,
    code: 'TOOL_LOOP_CIRCUIT_BREAKER',
    error: warning,
    loopGuardWarning: warning,
    loopGuard: {
      level: 2,
      toolName: displayTool,
      consecutiveCalls: cycles,
      cycleLength: period,
      shortCircuited: true,
      stopped,
    },
  };
}

function buildStagnationWarning(displayTool: string, stopped: boolean): string {
  if (stopped) {
    return `Stagnation watchdog stopped generation at ${displayTool}: recent calls repeatedly produced identical read-only outputs with no mutating progress.`;
  }
  return (
    `Stagnation watchdog detected repeated read-only calls around ${displayTool} with identical outputs and no mutating progress. ` +
    'Stop re-reading the same state: edit files, test a different hypothesis, or conclude with your verified findings.'
  );
}

/**
 * 2-level Doom-Loop, Repeating-Cycle & Stagnation Guard for multi-step agent turns.
 * - Level 1 (steer warning): attaches `loopGuardWarning` on the 3rd consecutive identical call,
 *   4th consecutive identical error signature, 3rd repeating k=2..4 cycle, or sliding-window stagnation.
 * - Level 2 (circuit breaker & clean stop): short-circuits on the 6th consecutive identical call
 *   (or 5th repeating k=2..4 cycle) and signals `shouldStop()` at the stop threshold.
 * Resets streaks immediately on genuinely different calls, fresh outputs, or mutating progress.
 */
export class ToolLoopGuard {
  private readonly warningThreshold: number;
  private readonly errorWarningThreshold: number;
  private readonly circuitBreakerThreshold: number;
  private readonly stopThreshold: number;
  private readonly cycleWarningThreshold: number;
  private readonly cycleCircuitBreakerThreshold: number;
  private readonly cycleStopThreshold: number;

  private lastCallFingerprint: string | null = null;
  private lastSuccessOutputFingerprint: string | null = null;
  private identicalCallStreak = 0;

  private lastErrorSignature: string | null = null;
  private identicalErrorStreak = 0;

  private recentCalls: CompletedCallRecord[] = [];

  private totalCalls = 0;
  private maxIdenticalCallStreak = 0;
  private maxIdenticalErrorStreak = 0;
  private level1Warnings = 0;
  private level2ShortCircuits = 0;
  private stopped = false;
  private stopReason: ToolLoopStopReason | null = null;
  private lastTriggeredTool: string | null = null;

  constructor(options: ToolLoopGuardOptions = {}) {
    this.warningThreshold = Math.max(2, options.warningThreshold ?? DEFAULT_LOOP_WARNING_THRESHOLD);
    this.errorWarningThreshold = Math.max(2, options.errorWarningThreshold ?? DEFAULT_ERROR_WARNING_THRESHOLD);
    this.circuitBreakerThreshold = Math.max(this.warningThreshold + 1, options.circuitBreakerThreshold ?? DEFAULT_CIRCUIT_BREAKER_THRESHOLD);
    this.stopThreshold = Math.max(this.circuitBreakerThreshold + 1, options.stopThreshold ?? DEFAULT_STOP_THRESHOLD);
    this.cycleWarningThreshold = Math.max(2, options.cycleWarningThreshold ?? DEFAULT_CYCLE_WARNING_THRESHOLD);
    this.cycleCircuitBreakerThreshold = Math.max(
      this.cycleWarningThreshold + 1,
      options.cycleCircuitBreakerThreshold ?? DEFAULT_CYCLE_CIRCUIT_BREAKER_THRESHOLD,
    );
    this.cycleStopThreshold = Math.max(this.cycleCircuitBreakerThreshold + 1, options.cycleStopThreshold ?? DEFAULT_CYCLE_STOP_THRESHOLD);
  }

  beforeExecute(toolName: string, args: unknown): ToolLoopBeforeDecision {
    this.totalCalls += 1;
    const { displayTool } = normalizeCallForFingerprint(toolName, args);
    const callFp = fingerprintToolCall(toolName, args);

    this.advanceIdenticalStreak(callFp);

    if (this.identicalCallStreak >= this.circuitBreakerThreshold) {
      return this.shortCircuitIdenticalCall(displayTool);
    }

    const pendingCycle = detectPendingCycle(this.recentCalls, callFp);
    if (pendingCycle && pendingCycle.cycles >= this.cycleCircuitBreakerThreshold) {
      return this.shortCircuitCycle(displayTool, callFp, pendingCycle);
    }

    return { action: 'allow' };
  }

  afterExecute(toolName: string, args: unknown, output: unknown): ToolLoopAfterDecision {
    const { displayTool } = normalizeCallForFingerprint(toolName, args);
    const callFp = fingerprintToolCall(toolName, args);
    const errorSig = extractNormalizedErrorSignature(toolName, output, false);
    const outputFp = errorSig ?? fingerprintOutput(output);

    this.recordRecentCall({ callFp, outputFp, isMutating: !errorSig && isMutatingToolCall(toolName, args) });

    if (errorSig) {
      this.recordErrorSignature(errorSig);
      return this.evaluatePostOutcome(displayTool, output, true);
    }

    this.lastErrorSignature = null;
    this.identicalErrorStreak = 0;

    if (this.lastSuccessOutputFingerprint !== null && outputFp !== this.lastSuccessOutputFingerprint) {
      this.identicalCallStreak = 1;
    }
    this.lastSuccessOutputFingerprint = outputFp;

    return this.evaluatePostOutcome(displayTool, output, false);
  }

  afterError(toolName: string, args: unknown, error: unknown): ToolLoopErrorDecision {
    const { displayTool } = normalizeCallForFingerprint(toolName, args);
    const callFp = fingerprintToolCall(toolName, args);
    const errorSig = extractNormalizedErrorSignature(toolName, error, true);
    this.recordRecentCall({ callFp, outputFp: errorSig ?? sha256('thrown_error'), isMutating: false });
    if (errorSig) this.recordErrorSignature(errorSig);

    const decision = this.evaluateWarning(displayTool, true);
    return {
      warned: decision.warned,
      warning: decision.warning,
      shouldStop: this.stopped,
    };
  }

  shouldStop(): boolean {
    return this.stopped;
  }

  getDiagnostics(): ToolLoopGuardDiagnostics {
    return {
      totalCalls: this.totalCalls,
      maxIdenticalCallStreak: this.maxIdenticalCallStreak,
      maxIdenticalErrorStreak: this.maxIdenticalErrorStreak,
      level1Warnings: this.level1Warnings,
      level2ShortCircuits: this.level2ShortCircuits,
      stopped: this.stopped,
      stopReason: this.stopReason,
      lastTriggeredTool: this.lastTriggeredTool,
    };
  }

  reset(): void {
    this.lastCallFingerprint = null;
    this.lastSuccessOutputFingerprint = null;
    this.identicalCallStreak = 0;
    this.lastErrorSignature = null;
    this.identicalErrorStreak = 0;
    this.recentCalls = [];
    this.totalCalls = 0;
    this.maxIdenticalCallStreak = 0;
    this.maxIdenticalErrorStreak = 0;
    this.level1Warnings = 0;
    this.level2ShortCircuits = 0;
    this.stopped = false;
    this.stopReason = null;
    this.lastTriggeredTool = null;
  }

  private advanceIdenticalStreak(callFp: string): void {
    if (callFp === this.lastCallFingerprint) {
      this.identicalCallStreak += 1;
    } else {
      this.lastCallFingerprint = callFp;
      this.lastSuccessOutputFingerprint = null;
      this.identicalCallStreak = 1;
    }
    if (this.identicalCallStreak > this.maxIdenticalCallStreak) {
      this.maxIdenticalCallStreak = this.identicalCallStreak;
    }
  }

  private shortCircuitIdenticalCall(displayTool: string): ToolLoopBeforeDecision {
    this.level2ShortCircuits += 1;
    this.lastTriggeredTool = displayTool;
    if (this.identicalCallStreak >= this.stopThreshold) {
      this.stopped = true;
      this.stopReason = 'identical_call_loop';
    }
    return {
      action: 'short-circuit',
      output: buildCircuitBreakerOutput(displayTool, this.identicalCallStreak, this.stopped),
      shouldStop: this.stopped,
    };
  }

  private shortCircuitCycle(displayTool: string, callFp: string, match: CycleMatch): ToolLoopBeforeDecision {
    this.level2ShortCircuits += 1;
    this.lastTriggeredTool = displayTool;
    this.recordRecentCall({ callFp, outputFp: match.expectedOutputFp, isMutating: false });
    if (match.cycles >= this.cycleStopThreshold) {
      this.stopped = true;
      this.stopReason = 'cycle_loop';
    }
    return {
      action: 'short-circuit',
      output: buildCycleCircuitBreakerOutput(displayTool, match.period, match.cycles, this.stopped),
      shouldStop: this.stopped,
    };
  }

  private recordRecentCall(record: CompletedCallRecord): void {
    this.recentCalls.push(record);
    if (this.recentCalls.length > MAX_HISTORY_ENTRIES) {
      this.recentCalls.splice(0, this.recentCalls.length - MAX_HISTORY_ENTRIES);
    }
  }

  private recordErrorSignature(errorSig: string): void {
    if (errorSig === this.lastErrorSignature) {
      this.identicalErrorStreak += 1;
    } else {
      this.lastErrorSignature = errorSig;
      this.identicalErrorStreak = 1;
    }
    if (this.identicalErrorStreak > this.maxIdenticalErrorStreak) {
      this.maxIdenticalErrorStreak = this.identicalErrorStreak;
    }
  }

  private evaluateStreakWarning(displayTool: string, hadError: boolean): { warned: boolean; warning?: string } {
    if (hadError && this.identicalErrorStreak >= this.stopThreshold) {
      this.stopped = true;
      this.stopReason ??= 'identical_error_loop';
      this.lastTriggeredTool = displayTool;
    }
    if (this.identicalCallStreak >= this.warningThreshold) {
      this.level1Warnings += 1;
      this.lastTriggeredTool = displayTool;
      return { warned: true, warning: buildSteerWarning(displayTool, 'identical_call', this.identicalCallStreak) };
    }
    if (hadError && this.identicalErrorStreak >= this.errorWarningThreshold) {
      this.level1Warnings += 1;
      this.lastTriggeredTool = displayTool;
      return { warned: true, warning: buildSteerWarning(displayTool, 'identical_error', this.identicalErrorStreak) };
    }
    return { warned: false };
  }

  private evaluateHistoryWarning(displayTool: string): { warned: boolean; warning?: string } {
    const completedCycle = detectCompletedCycle(this.recentCalls);
    if (completedCycle && completedCycle.cycles >= this.cycleWarningThreshold) {
      this.level1Warnings += 1;
      this.lastTriggeredTool = displayTool;
      return { warned: true, warning: buildCycleSteerWarning(displayTool, completedCycle.period, completedCycle.cycles) };
    }
    const stagnation = evaluateStagnation(this.recentCalls);
    if (!stagnation) return { warned: false };
    const shouldStop = stagnation === 'stop';
    if (shouldStop) {
      this.stopped = true;
      this.stopReason ??= 'stagnation_loop';
    }
    this.level1Warnings += 1;
    this.lastTriggeredTool = displayTool;
    return { warned: true, warning: buildStagnationWarning(displayTool, shouldStop) };
  }

  private evaluateWarning(displayTool: string, hadError: boolean): { warned: boolean; warning?: string } {
    const streak = this.evaluateStreakWarning(displayTool, hadError);
    return streak.warned ? streak : this.evaluateHistoryWarning(displayTool);
  }

  private evaluatePostOutcome(displayTool: string, output: unknown, hadError: boolean): ToolLoopAfterDecision {
    const decision = this.evaluateWarning(displayTool, hadError);
    return {
      output: decision.warned && decision.warning ? attachLoopGuardWarning(output, decision.warning) : output,
      warned: decision.warned,
      warning: decision.warning,
      shouldStop: this.stopped,
    };
  }
}
