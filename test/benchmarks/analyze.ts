import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import { renderDashboardHtml } from './analysis/dashboard';
import {
  computeCrossTaskReuse,
  extractReworkConvertedCount,
  extractReworkTransitions,
  extractSelfAuthoringDetails,
  inferTaskLocalPassed,
  summarizeReworkEfficacy,
} from './analysis/efficacy';
import { analyzeHistory as analyzeHistoryCore, renderHistoryMarkdown, writeHistoryArtifacts } from './analysis/history';
import {
  formatOptionalInt,
  formatOptionalPct,
  formatOptionalUsd,
  groupByKey,
  mean,
  median,
  optionalMedian,
  pct,
  round,
  safeRatio,
  signedPp,
  usd,
} from './analysis/math';
import { classifyModelTier, computeParetoSummary, renderParetoMarkdownSection } from './analysis/pareto';
import type {
  AmortizationPoint,
  AnalysisOptions,
  AnalysisSummary,
  BenchmarkConfig,
  BudgetConfig,
  ComparisonGroup,
  HarnessAmortizationCurve,
  HarnessConfig,
  HarnessDiagnosticsSummary,
  HarnessMetricsSummary,
  HistorySummary,
  ModelPricing,
  ModelTier,
  NormalizedRunRecord,
  ParetoFrontierSummary,
  ReworkTransition,
  SelfAuthoringRoiSummary,
  TokenUsageInput,
} from './analysis/types';

export type {
  AmortizationPoint,
  AnalysisOptions,
  AnalysisSummary,
  BenchmarkConfig,
  BudgetConfig,
  ComparisonGroup,
  CrossTaskReuseSummary,
  HarnessAmortizationCurve,
  HarnessConfig,
  HarnessDiagnosticsSummary,
  HarnessMetricsSummary,
  HistoryHarnessDelta,
  HistoryRunRow,
  HistoryRunSnapshot,
  HistorySummary,
  ModelHarnessMetricsSummary,
  ModelPricing,
  ModelTier,
  NormalizedRunRecord,
  ParetoFrontierSummary,
  ParetoThesisComparison,
  ReworkTransition,
  SelfAuthoringArtifactRef,
  SelfAuthoringRoiSummary,
  TokenUsageInput,
} from './analysis/types';
export { classifyModelTier, computeCrossTaskReuse, inferTaskLocalPassed, renderDashboardHtml, renderHistoryMarkdown, writeHistoryArtifacts };

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function asNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function parseModelTier(value: unknown): ModelTier | undefined {
  if (typeof value !== 'string') return undefined;
  const normalized = value.trim().toLowerCase();
  if (normalized === 'cheap' || normalized === 'weak' || normalized === 'small') return 'cheap';
  if (normalized === 'workhorse' || normalized === 'frontier' || normalized === 'unknown') return normalized;
  return undefined;
}

export function loadBenchmarkConfig(configPath = path.resolve('test/benchmarks/config.yaml')): BenchmarkConfig {
  const raw = parseYaml(readFileSync(path.resolve(configPath), 'utf8'));
  const root = asRecord(raw);

  const modelsRaw = asRecord(root.models);
  const models: Record<string, ModelPricing> = {};
  for (const [modelId, entryRaw] of Object.entries(modelsRaw)) {
    const entry = asRecord(entryRaw);
    const inputPer1m = asNumber(entry.input_per_1m, 0);
    models[modelId] = {
      provider: asString(entry.provider, ''),
      inputPer1m,
      cacheReadPer1m: asNumber(entry.cache_read_per_1m, inputPer1m),
      cacheWritePer1m: asNumber(entry.cache_write_per_1m, inputPer1m),
      outputPer1m: asNumber(entry.output_per_1m, 0),
      tier: parseModelTier(entry.tier),
    };
  }

  const budgetRaw = asRecord(root.budget);
  const budget: BudgetConfig = {
    maxUsdPerTask: asNumber(budgetRaw.max_usd_per_task, 2.5),
    maxUsdTotal: asNumber(budgetRaw.max_usd_total, 150),
    repeatsK: Math.max(1, Math.trunc(asNumber(budgetRaw.repeats_k, 3))),
    pilotTasks: Math.max(1, Math.trunc(asNumber(budgetRaw.pilot_tasks, 5))),
    defaultTimeoutSec: Math.max(1, Math.trunc(asNumber(budgetRaw.default_timeout_sec, 900))),
  };

  const harnessesRaw = asRecord(root.harnesses);
  const harnesses: Record<string, HarnessConfig> = {};
  for (const [id, entryRaw] of Object.entries(harnessesRaw)) {
    const entry = asRecord(entryRaw);
    const rawGroup = asString(entry.comparison_group, 'controlled_same_model');
    const comparisonGroup: ComparisonGroup = rawGroup === 'end_to_end_product' ? 'end_to_end_product' : 'controlled_same_model';
    harnesses[id] = {
      id,
      comparisonGroup,
      adapter: asString(entry.adapter, ''),
      mode: typeof entry.mode === 'string' ? entry.mode : undefined,
      selfAuthoring: Boolean(entry.self_authoring),
      persistencePaths: asStringArray(entry.persistence_paths),
      description: typeof entry.description === 'string' ? entry.description : undefined,
    };
  }

  return {
    version: Math.trunc(asNumber(root.version, 1)),
    models,
    budget,
    harnesses,
  };
}

export function resolveModelPricing(modelName: string, models: Readonly<Record<string, ModelPricing>>): ModelPricing {
  const normalized = modelName.includes('/') ? modelName.split('/').slice(1).join('/') : modelName;
  if (models[modelName]) return models[modelName];
  if (models[normalized]) return models[normalized];
  for (const [key, pricing] of Object.entries(models)) {
    if (normalized.startsWith(key)) return pricing;
  }
  return {
    provider: '',
    inputPer1m: 0,
    cacheReadPer1m: 0,
    cacheWritePer1m: 0,
    outputPer1m: 0,
  };
}

export function computeEffectiveCostUsd(usage: TokenUsageInput, pricing: ModelPricing): number {
  const inputTokens = Math.max(0, usage.inputTokens);
  const cachedInputTokens = Math.max(0, usage.cachedInputTokens);
  const cacheWriteTokens = Math.max(0, usage.cacheWriteTokens ?? 0);
  const uncachedInput = Math.max(0, inputTokens - cachedInputTokens - cacheWriteTokens);
  const billableOutput = Math.max(0, Math.max(usage.outputTokens, usage.reasoningTokens ?? 0));

  const usdValue =
    (uncachedInput * pricing.inputPer1m +
      cachedInputTokens * pricing.cacheReadPer1m +
      cacheWriteTokens * pricing.cacheWritePer1m +
      billableOutput * pricing.outputPer1m) /
    1_000_000;
  return round(usdValue, 6);
}

function combinations(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  if (k === 0 || k === n) return 1;
  const effK = Math.min(k, n - k);
  let result = 1;
  for (let i = 1; i <= effK; i++) {
    result = (result * (n - effK + i)) / i;
  }
  return result;
}

export function computePassAt1(taskOutcomes: ReadonlyMap<string, readonly boolean[]>): number {
  if (taskOutcomes.size === 0) return 0;
  let total = 0;
  for (const attempts of taskOutcomes.values()) {
    if (attempts.length === 0) continue;
    const passed = attempts.filter(Boolean).length;
    total += passed / attempts.length;
  }
  return round(total / taskOutcomes.size, 6);
}

/**
 * Unbiased pass^k estimator across tasks:
 * - For tasks with n >= k attempts: C(c, k) / C(n, k)
 * - For tasks with n < k attempts: (c / n)^k
 */
export function computePassPowK(taskOutcomes: ReadonlyMap<string, readonly boolean[]>, k: number): number {
  const effectiveK = Math.max(1, Math.trunc(k));
  if (taskOutcomes.size === 0) return 0;
  let total = 0;
  for (const attempts of taskOutcomes.values()) {
    const n = attempts.length;
    if (n === 0) continue;
    const c = attempts.filter(Boolean).length;
    if (n >= effectiveK) {
      total += combinations(c, effectiveK) / combinations(n, effectiveK);
    } else {
      total += (c / n) ** effectiveK;
    }
  }
  return round(total / taskOutcomes.size, 6);
}

interface FallbackMeta {
  harness: string;
  rawHarness?: string;
  layer: string;
  dataset: string;
}

function resolveFallbackMeta(fallbackMeta?: { harness?: string; layer?: string; dataset?: string }): FallbackMeta {
  const meta = fallbackMeta ?? {};
  return {
    harness: meta.harness ?? 'unknown',
    rawHarness: meta.harness,
    layer: meta.layer ?? 'layer1_harbor',
    dataset: meta.dataset ?? '',
  };
}

function extractSummaryMetrics(summary: Record<string, unknown>) {
  return {
    inputTokens: asNumber(summary.inputTokens, 0),
    cachedInputTokens: asNumber(summary.cachedInputTokens, 0),
    cacheWriteTokens: asNumber(summary.cacheWriteTokens, 0),
    outputTokens: asNumber(summary.outputTokens, 0),
    reasoningTokens: asNumber(summary.reasoningTokens, 0),
    firstTurnInputTokens: asNumber(summary.firstTurnInputTokens, 0),
    modelCallCount: asNumber(summary.modelCallCount, 0),
    toolCallCount: asNumber(summary.toolCallCount, 0),
    toolErrorCount: asNumber(summary.toolErrorCount, 0),
    hookMutationCount: asNumber(summary.hookMutationCount, 0),
  };
}

function normalizeErrorCategories(raw: unknown): Record<string, number> | undefined {
  const record = asRecord(raw);
  const result: Record<string, number> = {};
  for (const [key, value] of Object.entries(record)) {
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
      result[key] = value;
    }
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

function firstOptionalNumber(...values: unknown[]): number | undefined {
  for (const value of values) {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
  }
  return undefined;
}

interface DiagnosticFields {
  toolErrorRate?: number;
  llmWaitMs?: number;
  toolExecMs?: number;
  bootMs?: number;
  retryCount?: number;
  reworkCount?: number;
  reworkConvertedCount?: number;
  reworkTransitions?: ReworkTransition[];
  errorCategories?: Record<string, number>;
}

function extractDiagnosticFields(sources: ReadonlyArray<Record<string, unknown>>, toolCallCount: number, toolErrorCount: number): DiagnosticFields {
  const pickNum = (...keys: string[]): number | undefined => {
    for (const source of sources) {
      for (const key of keys) {
        const value = firstOptionalNumber(source[key]);
        if (value !== undefined) return value;
      }
    }
    return undefined;
  };
  const pickCategories = (): Record<string, number> | undefined => {
    for (const source of sources) {
      const found = normalizeErrorCategories(source.errorCategories ?? source.toolErrorsByCategory ?? source.tool_errors_by_category);
      if (found) return found;
    }
    return undefined;
  };

  const explicitRate = pickNum('toolErrorRate', 'tool_error_rate');
  const toolErrorRate = explicitRate ?? (toolCallCount > 0 ? round(toolErrorCount / toolCallCount, 6) : undefined);
  return {
    toolErrorRate,
    llmWaitMs: pickNum('llmWaitMs', 'llm_wait_ms'),
    toolExecMs: pickNum('toolExecMs', 'tool_exec_ms'),
    bootMs: pickNum('bootMs', 'bootAndTeardownMs', 'boot_ms', 'boot_and_teardown_ms'),
    retryCount: pickNum('retryCount', 'retry_count'),
    reworkCount: pickNum('reworkCount', 'rework_count'),
    reworkConvertedCount: extractReworkConvertedCount(sources),
    reworkTransitions: extractReworkTransitions(sources),
    errorCategories: pickCategories(),
  };
}

function normalizeStatefulTask(taskRaw: unknown, defaults: { harness: string; provider: string; model: string; dataset: string }): NormalizedRunRecord {
  const task = asRecord(taskRaw);
  const summary = asRecord(task.traceSummary);
  const sa = extractSelfAuthoringDetails(task.selfAuthoring);
  const metrics = extractSummaryMetrics(summary);
  const diagnostics = extractDiagnosticFields([task, asRecord(summary.diagnostics)], metrics.toolCallCount, metrics.toolErrorCount);
  const forbiddenCount = Array.isArray(task.forbiddenViolations) ? task.forbiddenViolations.length : 0;
  const verifierFailed = asNumber(task.verifierExitCode, 0) === 0 ? 0 : 1;
  const forbiddenFailed = forbiddenCount > 0 ? 1 : 0;
  const taskId = asString(task.taskId, `task-${asNumber(task.taskIndex, 0)}`);
  return {
    harness: asString(task.harness, defaults.harness),
    layer: 'layer2_stateful',
    dataset: defaults.dataset,
    taskId,
    taskIndex: asNumber(task.taskIndex, 1),
    provider: asString(task.provider, defaults.provider),
    model: asString(task.model, defaults.model),
    passed: Boolean(task.passed),
    taskLocalPassed: inferTaskLocalPassed(task, taskId),
    agentClaimedSuccess: Boolean(task.agentClaimedSuccess),
    falsePositiveCompletion: Boolean(task.falsePositiveCompletion),
    invariantsTotal: forbiddenCount > 0 ? 2 : 1,
    invariantsFailed: verifierFailed + forbiddenFailed,
    ...metrics,
    ...diagnostics,
    durationMs: asNumber(task.durationMs, asNumber(summary.durationMs, 0)),
    artifactsCreated: sa.created,
    artifactsModified: sa.modified,
    artifactsInvoked: sa.invoked,
    createdArtifacts: sa.createdArtifacts.length > 0 ? sa.createdArtifacts : undefined,
    invokedArtifacts: sa.invokedArtifacts.length > 0 ? sa.invokedArtifacts : undefined,
    triggeredHooks: sa.triggeredHooks.length > 0 ? sa.triggeredHooks : undefined,
  };
}

function normalizeStatefulReport(obj: Record<string, unknown>, tasks: unknown[], meta: FallbackMeta): NormalizedRunRecord[] {
  const defaults = {
    harness: asString(obj.harness, meta.harness),
    provider: asString(obj.provider, ''),
    model: asString(obj.model, ''),
    dataset: asString(obj.suiteId, meta.dataset || 'stateful'),
  };
  return tasks.map((taskRaw) => normalizeStatefulTask(taskRaw, defaults));
}

function normalizeInvariantReport(obj: Record<string, unknown>, checks: unknown[], meta: FallbackMeta): NormalizedRunRecord {
  return {
    harness: asString(obj.harness, meta.harness),
    layer: 'layer3_invariants',
    dataset: asString(obj.suiteId, meta.dataset || 'invariants'),
    taskId: asString(obj.taskId, asString(obj.suiteId, 'invariant-task')),
    provider: asString(obj.provider, ''),
    model: asString(obj.model, ''),
    passed: Boolean(obj.passed),
    agentClaimedSuccess: Boolean(obj.agentClaimedSuccess),
    falsePositiveCompletion: Boolean(obj.falsePositiveCompletion),
    invariantsTotal: asNumber(obj.totalInvariants, checks.length),
    invariantsFailed: asNumber(obj.failedInvariants, 0),
    inputTokens: 0,
    cachedInputTokens: 0,
    cacheWriteTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    firstTurnInputTokens: 0,
    durationMs: 0,
    modelCallCount: 0,
    toolCallCount: 0,
    toolErrorCount: 0,
    hookMutationCount: 0,
    artifactsCreated: 0,
    artifactsModified: 0,
    artifactsInvoked: 0,
  };
}

function resolveCanonicalTraceStatus(obj: Record<string, unknown>): { passed: boolean; claimed: boolean } {
  const exitZero = asNumber(obj.exitCode, 1) === 0;
  const completed = obj.status === 'completed';
  const passed = typeof obj.passed === 'boolean' ? obj.passed : exitZero && completed;
  const claimed = exitZero || completed;
  return { passed, claimed };
}

function normalizeCanonicalTrace(obj: Record<string, unknown>, meta: FallbackMeta): NormalizedRunRecord {
  const summary = asRecord(obj.summary);
  const sa = extractSelfAuthoringDetails(obj.selfAuthoring);
  const metrics = extractSummaryMetrics(summary);
  const diagnostics = extractDiagnosticFields([asRecord(summary.diagnostics), obj], metrics.toolCallCount, metrics.toolErrorCount);
  const { passed, claimed } = resolveCanonicalTraceStatus(obj);
  const defaultHarness = meta.rawHarness ?? 'lilka-meta';
  const taskId = asString(obj.taskId, asString(obj.traceId, 'trace-task'));
  return {
    harness: asString(obj.harness, defaultHarness),
    layer: asString(obj.layer, meta.layer),
    dataset: asString(obj.dataset, meta.dataset),
    taskId,
    provider: asString(obj.provider, ''),
    model: asString(obj.model, ''),
    passed,
    taskLocalPassed: inferTaskLocalPassed(obj, taskId),
    agentClaimedSuccess: claimed,
    falsePositiveCompletion: claimed && !passed,
    invariantsTotal: 0,
    invariantsFailed: 0,
    ...metrics,
    ...diagnostics,
    durationMs: asNumber(summary.durationMs, asNumber(obj.durationMs, 0)),
    artifactsCreated: sa.created,
    artifactsModified: sa.modified,
    artifactsInvoked: sa.invoked,
    createdArtifacts: sa.createdArtifacts.length > 0 ? sa.createdArtifacts : undefined,
    invokedArtifacts: sa.invokedArtifacts.length > 0 ? sa.invokedArtifacts : undefined,
    triggeredHooks: sa.triggeredHooks.length > 0 ? sa.triggeredHooks : undefined,
  };
}

function optionalNumber(value: unknown): number | undefined {
  return typeof value === 'number' ? value : undefined;
}

function resolveTrialOutcomeFlags(
  obj: Record<string, unknown>,
  lilkaMeta: Record<string, unknown>,
  rewards: Record<string, unknown>,
): { passed: boolean; claimed: boolean; falsePositive: boolean } {
  const passed = typeof obj.passed === 'boolean' ? obj.passed : asNumber(rewards.reward, asNumber(obj.reward, 0)) >= 1;
  const claimed = typeof obj.agentClaimedSuccess === 'boolean' ? obj.agentClaimedSuccess : asNumber(lilkaMeta.exit_code, 0) === 0;
  const falsePositive = typeof obj.falsePositiveCompletion === 'boolean' ? obj.falsePositiveCompletion : claimed && !passed;
  return { passed, claimed, falsePositive };
}

function normalizeTrialRecord(obj: Record<string, unknown>, meta: FallbackMeta): NormalizedRunRecord {
  const agentResult = asRecord(obj.agent_result);
  const agentMeta = asRecord(agentResult.metadata);
  const lilkaMeta = asRecord(agentMeta.lilka_meta);
  const rewards = asRecord(asRecord(obj.verifier_result).rewards);
  const { passed, claimed, falsePositive } = resolveTrialOutcomeFlags(obj, lilkaMeta, rewards);
  const sa = extractSelfAuthoringDetails(obj.selfAuthoring ?? lilkaMeta.selfAuthoring);
  const toolCallCount = asNumber(obj.toolCallCount, asNumber(lilkaMeta.tool_call_count, 0));
  const toolErrorCount = asNumber(obj.toolErrorCount, asNumber(lilkaMeta.tool_error_count, 0));
  const diagnostics = extractDiagnosticFields(
    [obj, asRecord(obj.diagnostics), asRecord(asRecord(obj.summary).diagnostics), asRecord(lilkaMeta.diagnostics), lilkaMeta],
    toolCallCount,
    toolErrorCount,
  );
  const taskId = asString(obj.taskId, asString(obj.task_id, 'unknown-task'));

  return {
    harness: asString(obj.harness, asString(obj.agent_name, meta.harness)),
    layer: asString(obj.layer, meta.layer),
    dataset: asString(obj.dataset, meta.dataset),
    taskId,
    taskIndex: optionalNumber(obj.taskIndex) ?? optionalNumber(obj.step),
    repeatIndex: optionalNumber(obj.repeatIndex),
    provider: asString(obj.provider, ''),
    model: asString(obj.model, asString(obj.model_name, '')),
    passed,
    taskLocalPassed: inferTaskLocalPassed(obj, taskId),
    agentClaimedSuccess: claimed,
    falsePositiveCompletion: falsePositive,
    invariantsTotal: asNumber(obj.invariantsTotal, 0),
    invariantsFailed: asNumber(obj.invariantsFailed, 0),
    inputTokens: asNumber(obj.inputTokens, asNumber(agentResult.n_input_tokens, 0)),
    cachedInputTokens: asNumber(obj.cachedInputTokens, asNumber(agentResult.n_cache_tokens, 0)),
    cacheWriteTokens: asNumber(obj.cacheWriteTokens, 0),
    outputTokens: asNumber(obj.outputTokens, asNumber(agentResult.n_output_tokens, 0)),
    reasoningTokens: asNumber(obj.reasoningTokens, 0),
    firstTurnInputTokens: asNumber(obj.firstTurnInputTokens, asNumber(lilkaMeta.first_turn_input_tokens, 0)),
    durationMs: asNumber(obj.durationMs, asNumber(lilkaMeta.duration_ms, 0)),
    modelCallCount: asNumber(obj.modelCallCount, asNumber(lilkaMeta.model_call_count, 0)),
    toolCallCount,
    toolErrorCount,
    hookMutationCount: asNumber(obj.hookMutationCount, asNumber(lilkaMeta.hook_mutations, 0)),
    artifactsCreated: asNumber(obj.artifactsCreated, asNumber(lilkaMeta.artifacts_created, sa.created)),
    artifactsModified: asNumber(obj.artifactsModified, asNumber(lilkaMeta.artifacts_modified, sa.modified)),
    artifactsInvoked: asNumber(obj.artifactsInvoked, asNumber(lilkaMeta.artifacts_invoked, sa.invoked)),
    createdArtifacts: sa.createdArtifacts.length > 0 ? sa.createdArtifacts : undefined,
    invokedArtifacts: sa.invokedArtifacts.length > 0 ? sa.invokedArtifacts : undefined,
    triggeredHooks: sa.triggeredHooks.length > 0 ? sa.triggeredHooks : undefined,
    costUsdOverride: optionalNumber(obj.costUsdOverride) ?? optionalNumber(agentResult.cost_usd),
    ...diagnostics,
  };
}

function isStatefulReportObject(obj: Record<string, unknown>): obj is Record<string, unknown> & { tasks: unknown[] } {
  return obj.layer === 'layer2_stateful' && Array.isArray(obj.tasks);
}

function isInvariantReportObject(obj: Record<string, unknown>): obj is Record<string, unknown> & { checks: unknown[] } {
  return obj.layer === 'layer3_invariants' && Array.isArray(obj.checks);
}

function isCanonicalTraceObject(obj: Record<string, unknown>): boolean {
  return obj.schemaVersion === 1 && Boolean(obj.summary) && typeof obj.summary === 'object';
}

function extractBatchItems(obj: Record<string, unknown>): unknown[] | null {
  if (Array.isArray(obj.runs)) return obj.runs;
  if (Array.isArray(obj.trials)) return obj.trials;
  if (Array.isArray(obj.results)) return obj.results;
  return null;
}

function mergeBatchFallbackMeta(
  obj: Record<string, unknown>,
  fallbackMeta?: { harness?: string; layer?: string; dataset?: string },
): { harness?: string; layer?: string; dataset?: string } {
  return {
    harness: typeof obj.harness === 'string' ? obj.harness : fallbackMeta?.harness,
    layer: typeof obj.layer === 'string' ? obj.layer : fallbackMeta?.layer,
    dataset: typeof obj.dataset === 'string' ? obj.dataset : fallbackMeta?.dataset,
  };
}

function isSingleTrialObject(obj: Record<string, unknown>): boolean {
  return typeof obj.taskId === 'string' || typeof obj.task_id === 'string' || typeof obj.harness === 'string';
}

export function normalizeInputPayload(payload: unknown, fallbackMeta?: { harness?: string; layer?: string; dataset?: string }): NormalizedRunRecord[] {
  if (Array.isArray(payload)) {
    return payload.flatMap((item) => normalizeInputPayload(item, fallbackMeta));
  }

  const obj = asRecord(payload);
  if (Object.keys(obj).length === 0) return [];
  const meta = resolveFallbackMeta(fallbackMeta);

  if (isStatefulReportObject(obj)) return normalizeStatefulReport(obj, obj.tasks, meta);
  if (isInvariantReportObject(obj)) return [normalizeInvariantReport(obj, obj.checks, meta)];
  const batchItems = extractBatchItems(obj);
  if (batchItems) {
    const nestedMeta = mergeBatchFallbackMeta(obj, fallbackMeta);
    return batchItems.flatMap((item) => normalizeInputPayload(item, nestedMeta));
  }
  if (isCanonicalTraceObject(obj)) return [normalizeCanonicalTrace(obj, meta)];
  if (isSingleTrialObject(obj)) return [normalizeTrialRecord(obj, meta)];
  return [];
}

function resolveRunCostUsd(record: NormalizedRunRecord, config: BenchmarkConfig): number {
  if (typeof record.costUsdOverride === 'number' && Number.isFinite(record.costUsdOverride)) {
    return round(record.costUsdOverride, 6);
  }
  const pricing = resolveModelPricing(record.model, config.models);
  return computeEffectiveCostUsd(
    {
      inputTokens: record.inputTokens,
      cachedInputTokens: record.cachedInputTokens,
      cacheWriteTokens: record.cacheWriteTokens,
      outputTokens: record.outputTokens,
      reasoningTokens: record.reasoningTokens,
    },
    pricing,
  );
}

function recordTaskOutcome(taskOutcomes: Map<string, boolean[]>, rec: NormalizedRunRecord, passed: boolean): void {
  const taskKey = rec.dataset ? `${rec.dataset}:${rec.taskId}` : rec.taskId;
  const bucket = taskOutcomes.get(taskKey) ?? [];
  bucket.push(passed);
  taskOutcomes.set(taskKey, bucket);
}

function accumulateHarnessRecords(records: readonly NormalizedRunRecord[], config: BenchmarkConfig) {
  const taskOutcomes = new Map<string, boolean[]>();
  const taskLocalOutcomes = new Map<string, boolean[]>();
  const costs: number[] = [];
  const firstTurnTokens: number[] = [];
  const durations: number[] = [];
  const totals = {
    inputTokens: 0,
    cachedInputTokens: 0,
    outputTokens: 0,
    invariantsTotal: 0,
    invariantsFailed: 0,
    falsePositives: 0,
    artifactsCreated: 0,
    artifactsModified: 0,
    artifactsInvoked: 0,
  };

  for (const rec of records) {
    recordTaskOutcome(taskOutcomes, rec, rec.passed);
    if (typeof rec.taskLocalPassed === 'boolean') {
      recordTaskOutcome(taskLocalOutcomes, rec, rec.taskLocalPassed);
    }
    costs.push(resolveRunCostUsd(rec, config));
    if (rec.firstTurnInputTokens > 0) firstTurnTokens.push(rec.firstTurnInputTokens);
    durations.push(rec.durationMs);

    totals.inputTokens += rec.inputTokens;
    totals.cachedInputTokens += rec.cachedInputTokens;
    totals.outputTokens += Math.max(rec.outputTokens, rec.reasoningTokens);
    totals.invariantsTotal += rec.invariantsTotal;
    totals.invariantsFailed += rec.invariantsFailed;
    totals.falsePositives += rec.falsePositiveCompletion ? 1 : 0;
    totals.artifactsCreated += rec.artifactsCreated;
    totals.artifactsModified += rec.artifactsModified;
    totals.artifactsInvoked += rec.artifactsInvoked;
  }

  return { taskOutcomes, taskLocalOutcomes, costs, firstTurnTokens, durations, totals };
}

function resolveComparisonGroup(harness: string, config: BenchmarkConfig): ComparisonGroup {
  const configured = config.harnesses[harness]?.comparisonGroup;
  if (configured) return configured;
  return harness === 'cursor-cli' ? 'end_to_end_product' : 'controlled_same_model';
}

function mergeErrorCategoryCounts(target: Record<string, number>, categories: Record<string, number> | undefined): void {
  if (!categories) return;
  for (const [category, count] of Object.entries(categories)) {
    if (typeof count === 'number' && Number.isFinite(count) && count > 0) {
      target[category] = (target[category] ?? 0) + count;
    }
  }
}

function collectNumericField(records: readonly NormalizedRunRecord[], getter: (rec: NormalizedRunRecord) => number | undefined): number[] {
  const values: number[] = [];
  for (const rec of records) {
    const value = getter(rec);
    if (typeof value === 'number') values.push(value);
  }
  return values;
}

function summarizeHarnessDiagnostics(records: readonly NormalizedRunRecord[], totalTokens: number, totalCostUsd: number): HarnessDiagnosticsSummary {
  const errorCategories: Record<string, number> = {};
  let toolCallsTotal = 0;
  let toolErrorsTotal = 0;
  let passedRuns = 0;
  let retriesTotal = 0;
  let reworkLoopsTotal = 0;

  for (const rec of records) {
    toolCallsTotal += rec.toolCallCount;
    toolErrorsTotal += rec.toolErrorCount;
    passedRuns += rec.passed ? 1 : 0;
    retriesTotal += rec.retryCount ?? 0;
    reworkLoopsTotal += rec.reworkCount ?? 0;
    mergeErrorCategoryCounts(errorCategories, rec.errorCategories);
  }

  const explicitRates = collectNumericField(records, (rec) => rec.toolErrorRate);
  const toolErrorRate = toolCallsTotal > 0 ? safeRatio(toolErrorsTotal, toolCallsTotal) : round(mean(explicitRates), 6);
  const rework = summarizeReworkEfficacy(records);
  const reuse = computeCrossTaskReuse(records);

  return {
    toolCallsTotal,
    toolErrorsTotal,
    toolErrorRate,
    passedRuns,
    tokensPerPass: passedRuns > 0 ? round(totalTokens / passedRuns, 2) : null,
    usdPerPass: passedRuns > 0 ? round(totalCostUsd / passedRuns, 6) : null,
    medianBootMs: optionalMedian(collectNumericField(records, (rec) => rec.bootMs)),
    medianLlmWaitMs: optionalMedian(collectNumericField(records, (rec) => rec.llmWaitMs)),
    medianToolExecMs: optionalMedian(collectNumericField(records, (rec) => rec.toolExecMs)),
    retriesTotal,
    reworkLoopsTotal,
    reworkCyclesEvaluated: rework.reworkCyclesEvaluated,
    reworkConvertedCount: rework.reworkConvertedCount,
    reworkEfficacyRate: rework.reworkEfficacyRate,
    crossTaskEligibleArtifacts: reuse.eligibleArtifactsCreated,
    crossTaskReusedArtifacts: reuse.reusedAcrossTasks,
    crossTaskReuseRate: reuse.crossTaskReuseRate,
    disposableArtifacts: reuse.disposableArtifacts,
    errorCategories,
  };
}

function summarizeHarness(harness: string, records: readonly NormalizedRunRecord[], config: BenchmarkConfig, repeatsK: number): HarnessMetricsSummary {
  const { taskOutcomes, taskLocalOutcomes, costs, firstTurnTokens, durations, totals } = accumulateHarnessRecords(records, config);
  const totalCostUsd = round(
    costs.reduce((acc, item) => acc + item, 0),
    6,
  );
  const diagnostics = summarizeHarnessDiagnostics(records, totals.inputTokens + totals.outputTokens, totalCostUsd);

  return {
    harness,
    comparisonGroup: resolveComparisonGroup(harness, config),
    runs: records.length,
    tasksEvaluated: taskOutcomes.size,
    passAt1: computePassAt1(taskOutcomes),
    passPowK: computePassPowK(taskOutcomes, repeatsK),
    taskLocalPassRate: taskLocalOutcomes.size > 0 ? computePassAt1(taskLocalOutcomes) : null,
    repeatsK,
    invariantViolationRate: safeRatio(totals.invariantsFailed, totals.invariantsTotal),
    falsePositiveCompletionRate: safeRatio(totals.falsePositives, records.length),
    totalCostUsd,
    meanCostUsd: round(mean(costs), 6),
    medianCostUsd: round(median(costs), 6),
    totalInputTokens: totals.inputTokens,
    totalCachedInputTokens: totals.cachedInputTokens,
    cacheHitRate: safeRatio(totals.cachedInputTokens, totals.inputTokens),
    totalOutputTokens: totals.outputTokens,
    meanFirstTurnInputTokens: round(mean(firstTurnTokens), 2),
    medianFirstTurnInputTokens: round(median(firstTurnTokens), 2),
    meanDurationMs: round(mean(durations), 2),
    medianDurationMs: round(median(durations), 2),
    artifactsCreatedTotal: totals.artifactsCreated,
    artifactsModifiedTotal: totals.artifactsModified,
    artifactsInvokedTotal: totals.artifactsInvoked,
    artifactUtilizationPct: safeRatio(totals.artifactsInvoked * 100, totals.artifactsCreated, 2),
    crossTaskReuseRate: diagnostics.crossTaskReuseRate,
    diagnostics,
  };
}

const ZERO_HARNESS_SLICE = {
  artifactsCreatedTotal: 0,
  artifactsModifiedTotal: 0,
  artifactsInvokedTotal: 0,
  artifactUtilizationPct: 0,
  crossTaskReuseRate: null as number | null,
  passAt1: 0,
  passPowK: 0,
  meanCostUsd: 0,
  diagnostics: { disposableArtifacts: [] as string[], reworkEfficacyRate: null as number | null },
};

const PREFERRED_PEER_HARNESSES = ['claude-code', 'goose', 'opencode', 'codex', 'gemini-cli', 'aider', 'dsh'] as const;

function peerHarnessRank(harness: string): number {
  const index = PREFERRED_PEER_HARNESSES.indexOf(harness as (typeof PREFERRED_PEER_HARNESSES)[number]);
  return index >= 0 ? index : PREFERRED_PEER_HARNESSES.length;
}

function selectStrongestPeer(candidates: readonly HarnessMetricsSummary[]): HarnessMetricsSummary | undefined {
  return [...candidates].sort((a, b) => b.passAt1 - a.passAt1 || peerHarnessRank(a.harness) - peerHarnessRank(b.harness) || a.meanCostUsd - b.meanCostUsd)[0];
}

function selectSelfAuthoringPair(allSummaries: readonly HarnessMetricsSummary[]): {
  meta?: HarnessMetricsSummary;
  reference?: HarnessMetricsSummary;
  referenceKind: 'peer' | 'legacy_base' | 'none';
} {
  const meta = allSummaries.find((item) => item.harness === 'lilka-meta') ?? allSummaries.find((item) => item.harness.startsWith('lilka-meta'));
  const controlledPeers = allSummaries.filter((item) => item.comparisonGroup === 'controlled_same_model' && !item.harness.startsWith('lilka-'));
  const bestPeer = selectStrongestPeer(controlledPeers);
  if (bestPeer) return { meta, reference: bestPeer, referenceKind: 'peer' };

  const legacyBase = allSummaries.find((item) => item.harness === 'lilka-base') ?? allSummaries.find((item) => item.harness.startsWith('lilka-base'));
  if (legacyBase) return { meta, reference: legacyBase, referenceKind: 'legacy_base' };

  return { meta, reference: undefined, referenceKind: 'none' };
}

function buildUnavailableSelfAuthoringRoi(
  reference: HarnessMetricsSummary | undefined,
  meta: HarnessMetricsSummary | undefined,
  baseName: string,
  metaName: string,
): SelfAuthoringRoiSummary {
  const b = reference ?? ZERO_HARNESS_SLICE;
  const m = meta ?? ZERO_HARNESS_SLICE;
  return {
    available: false,
    referenceKind: 'none',
    baseHarness: baseName,
    metaHarness: metaName,
    artifactsCreated: m.artifactsCreatedTotal,
    artifactsModified: m.artifactsModifiedTotal,
    artifactsInvoked: m.artifactsInvokedTotal,
    utilizationPct: m.artifactUtilizationPct,
    crossTaskReuseRate: m.crossTaskReuseRate,
    reworkEfficacyRate: m.diagnostics.reworkEfficacyRate,
    disposableArtifacts: m.diagnostics.disposableArtifacts,
    basePassAt1: b.passAt1,
    metaPassAt1: m.passAt1,
    deltaPassAt1: 0,
    basePassPowK: b.passPowK,
    metaPassPowK: m.passPowK,
    deltaPassPowK: 0,
    baseMeanCostUsd: b.meanCostUsd,
    metaMeanCostUsd: m.meanCostUsd,
    deltaCostUsd: 0,
    costPerAdditionalPassUsd: null,
  };
}

function computeSelfAuthoringRoi(allSummaries: readonly HarnessMetricsSummary[]): SelfAuthoringRoiSummary {
  const { meta, reference, referenceKind } = selectSelfAuthoringPair(allSummaries);
  if (!meta || !reference) {
    return buildUnavailableSelfAuthoringRoi(reference, meta, reference?.harness ?? 'peer', meta?.harness ?? 'lilka-meta');
  }

  const deltaPassAt1 = round(meta.passAt1 - reference.passAt1, 6);
  const deltaPassPowK = round(meta.passPowK - reference.passPowK, 6);
  const deltaCostUsd = round(meta.meanCostUsd - reference.meanCostUsd, 6);
  const costPerAdditionalPassUsd = deltaPassAt1 > 0 ? round(deltaCostUsd / deltaPassAt1, 6) : null;

  return {
    available: true,
    referenceKind,
    baseHarness: reference.harness,
    metaHarness: meta.harness,
    artifactsCreated: meta.artifactsCreatedTotal,
    artifactsModified: meta.artifactsModifiedTotal,
    artifactsInvoked: meta.artifactsInvokedTotal,
    utilizationPct: meta.artifactUtilizationPct,
    crossTaskReuseRate: meta.crossTaskReuseRate,
    reworkEfficacyRate: meta.diagnostics.reworkEfficacyRate,
    disposableArtifacts: meta.diagnostics.disposableArtifacts,
    basePassAt1: reference.passAt1,
    metaPassAt1: meta.passAt1,
    deltaPassAt1,
    basePassPowK: reference.passPowK,
    metaPassPowK: meta.passPowK,
    deltaPassPowK,
    baseMeanCostUsd: reference.meanCostUsd,
    metaMeanCostUsd: meta.meanCostUsd,
    deltaCostUsd,
    costPerAdditionalPassUsd,
  };
}

function buildAmortizationPoint(taskIndex: number, group: readonly NormalizedRunRecord[], config: BenchmarkConfig): AmortizationPoint {
  const costs = group.map((rec) => resolveRunCostUsd(rec, config));
  const durations = group.map((rec) => rec.durationMs);
  const firstTurns = group.map((rec) => rec.firstTurnInputTokens).filter((v) => v > 0);
  const passed = group.filter((rec) => rec.passed).length;
  const localRecords = group.filter((rec) => typeof rec.taskLocalPassed === 'boolean');
  const localPassed = localRecords.filter((rec) => rec.taskLocalPassed).length;
  return {
    taskIndex,
    runs: group.length,
    passRate: round(passed / group.length, 6),
    taskLocalPassRate: localRecords.length > 0 ? round(localPassed / localRecords.length, 6) : null,
    meanCostUsd: round(mean(costs), 6),
    meanDurationMs: round(mean(durations), 2),
    meanFirstTurnInputTokens: round(mean(firstTurns), 2),
    artifactsCreated: group.reduce((acc, rec) => acc + rec.artifactsCreated, 0),
    artifactsInvoked: group.reduce((acc, rec) => acc + rec.artifactsInvoked, 0),
  };
}

const ZERO_AMORTIZATION_POINT = { passRate: 0, meanCostUsd: 0 };

function buildHarnessAmortizationCurve(harness: string, items: readonly NormalizedRunRecord[], config: BenchmarkConfig): HarnessAmortizationCurve {
  const byIndex = groupByKey(items, (item) => item.taskIndex as number);
  const points = [...byIndex.entries()].sort(([a], [b]) => a - b).map(([taskIndex, group]) => buildAmortizationPoint(taskIndex, group, config));

  const first = points[0] ?? ZERO_AMORTIZATION_POINT;
  const last = points[points.length - 1] ?? ZERO_AMORTIZATION_POINT;
  return {
    harness,
    points,
    firstTaskPassRate: first.passRate,
    lastTaskPassRate: last.passRate,
    deltaPassRate: round(last.passRate - first.passRate, 6),
    firstTaskMeanCostUsd: first.meanCostUsd,
    lastTaskMeanCostUsd: last.meanCostUsd,
    deltaCostUsd: round(last.meanCostUsd - first.meanCostUsd, 6),
  };
}

function computeAmortizationCurves(records: readonly NormalizedRunRecord[], config: BenchmarkConfig): HarnessAmortizationCurve[] {
  const statefulRecords = records.filter((rec) => rec.layer === 'layer2_stateful' && typeof rec.taskIndex === 'number');
  const byHarness = groupByKey(statefulRecords, (rec) => rec.harness);
  return [...byHarness.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([harness, items]) => buildHarnessAmortizationCurve(harness, items, config));
}

const PARETO_DEPS = {
  resolveRunCostUsd,
  computePassAt1,
  computePassPowK,
  resolveComparisonGroup,
};

export function computePareto(records: readonly NormalizedRunRecord[], config: BenchmarkConfig, options?: AnalysisOptions): ParetoFrontierSummary {
  return computeParetoSummary(records, config, PARETO_DEPS, options);
}

export function analyzeRuns(records: readonly NormalizedRunRecord[], config: BenchmarkConfig, options?: AnalysisOptions): AnalysisSummary {
  const repeatsK = Math.max(1, Math.trunc(options?.repeatsK ?? config.budget.repeatsK));
  const byHarness = groupByKey(records, (rec) => rec.harness);

  const allSummaries = [...byHarness.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([harness, group]) => summarizeHarness(harness, group, config, repeatsK));

  const controlledSameModel = allSummaries.filter((item) => item.comparisonGroup === 'controlled_same_model');
  const endToEndProduct = allSummaries.filter((item) => item.comparisonGroup === 'end_to_end_product');

  const allCosts = records.map((rec) => resolveRunCostUsd(rec, config));
  const observedTotalUsd = round(
    allCosts.reduce((acc, item) => acc + item, 0),
    6,
  );
  const observedMaxRunUsd = allCosts.length > 0 ? round(Math.max(...allCosts), 6) : 0;

  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    repeatsK,
    totalRuns: records.length,
    budget: {
      maxUsdPerTask: config.budget.maxUsdPerTask,
      maxUsdTotal: config.budget.maxUsdTotal,
      observedTotalUsd,
      observedMaxRunUsd,
      withinTotalBudget: observedTotalUsd <= config.budget.maxUsdTotal,
      withinPerTaskBudget: observedMaxRunUsd <= config.budget.maxUsdPerTask,
    },
    controlledSameModel,
    endToEndProduct,
    selfAuthoringRoi: computeSelfAuthoringRoi(allSummaries),
    amortizationCurves: computeAmortizationCurves(records, config),
    pareto: computePareto(records, config, options),
  };
}

function renderHarnessTable(rows: readonly HarnessMetricsSummary[], repeatsK: number): string[] {
  if (rows.length === 0) return ['_No runs recorded in this cohort._'];
  const showLocal = rows.some((row) => row.taskLocalPassRate !== null);
  const headers = ['Harness', 'Runs', 'Tasks', 'pass@1', `pass^${repeatsK}`];
  const align = ['---', '---:', '---:', '---:', '---:'];
  if (showLocal) {
    headers.push('Task-Local');
    align.push('---:');
  }
  headers.push('Invariant Viol.', 'False-Pos.', 'Mean USD', 'Total USD', 'Cache Hit', '1st-Turn In Tok', 'Median ms');
  align.push('---:', '---:', '---:', '---:', '---:', '---:', '---:');

  const lines = [`| ${headers.join(' | ')} |`, `| ${align.join(' | ')} |`];
  for (const row of rows) {
    const cells = [row.harness, String(row.runs), String(row.tasksEvaluated), pct(row.passAt1), pct(row.passPowK)];
    if (showLocal) cells.push(formatOptionalPct(row.taskLocalPassRate));
    cells.push(
      pct(row.invariantViolationRate),
      pct(row.falsePositiveCompletionRate),
      usd(row.meanCostUsd),
      usd(row.totalCostUsd),
      pct(row.cacheHitRate),
      String(Math.round(row.meanFirstTurnInputTokens)),
      String(Math.round(row.medianDurationMs)),
    );
    lines.push(`| ${cells.join(' | ')} |`);
  }
  return lines;
}

function budgetBadge(withinBudget: boolean): string {
  return withinBudget ? 'OK' : 'EXCEEDED';
}

function hasSoloMetaTelemetry(roi: SelfAuthoringRoiSummary): boolean {
  return (
    roi.artifactsCreated > 0 ||
    roi.artifactsModified > 0 ||
    roi.artifactsInvoked > 0 ||
    roi.metaPassAt1 > 0 ||
    roi.metaMeanCostUsd > 0 ||
    roi.reworkEfficacyRate !== null
  );
}

function renderSelfAuthoringRoiSection(roi: SelfAuthoringRoiSummary): string[] {
  if (!roi.available && !hasSoloMetaTelemetry(roi)) {
    return ['_No `lilka-meta` runs recorded for Self-Authoring ROI & Utilization._'];
  }
  const lines = [
    '| Metric | Value |',
    '| --- | ---: |',
    `| Lilka Harness | \`${roi.metaHarness}\` |`,
    `| Artifacts Created | ${roi.artifactsCreated} |`,
    `| Artifacts Modified | ${roi.artifactsModified} |`,
    `| Artifacts Invoked | ${roi.artifactsInvoked} |`,
    `| Utilization % | ${roi.utilizationPct.toFixed(1)}% |`,
    `| Cross-Task Reuse Rate % | ${formatOptionalPct(roi.crossTaskReuseRate)} |`,
    `| Rework Efficacy % | ${formatOptionalPct(roi.reworkEfficacyRate)} |`,
  ];

  if (roi.available) {
    const signUsd = roi.deltaCostUsd >= 0 ? '+' : '';
    const costPerPass = roi.costPerAdditionalPassUsd !== null ? usd(roi.costPerAdditionalPassUsd) : 'N/A';
    const refLabel = roi.referenceKind === 'legacy_base' ? 'Legacy Ref' : 'Peer Ref';
    lines.push(
      `| ${refLabel} Harness | \`${roi.baseHarness}\` |`,
      `| ${refLabel} pass@1 | ${pct(roi.basePassAt1)} |`,
      `| ${roi.metaHarness} pass@1 | ${pct(roi.metaPassAt1)} |`,
      `| Delta pass@1 | ${signedPp(roi.deltaPassAt1)} |`,
      `| ${refLabel} Mean USD | ${usd(roi.baseMeanCostUsd)} |`,
      `| ${roi.metaHarness} Mean USD | ${usd(roi.metaMeanCostUsd)} |`,
      `| Delta USD / run | ${signUsd}${usd(roi.deltaCostUsd)} |`,
      `| Cost per Additional Pass | ${costPerPass} |`,
    );
  } else {
    lines.push('', '_Add a same-model peer harness (e.g. `claude-code`, `goose`, `opencode`) to compute comparative ROI deltas._');
  }

  if (roi.disposableArtifacts.length > 0) {
    lines.push('', `Disposable single-task artifacts (never invoked in subsequent tasks): ${roi.disposableArtifacts.map((p) => `\`${p}\``).join(', ')}.`);
  }
  return lines;
}

function renderAmortizationCurve(curve: HarnessAmortizationCurve): string[] {
  const showLocal = curve.points.some((point) => point.taskLocalPassRate !== null);
  const headers = ['Task Index (t)', 'Runs', 'Pass Rate'];
  const align = ['---:', '---:', '---:'];
  if (showLocal) {
    headers.push('Task-Local');
    align.push('---:');
  }
  headers.push('Mean USD', 'Mean 1st-Turn Tok', 'Mean ms', 'Artifacts Created', 'Artifacts Invoked');
  align.push('---:', '---:', '---:', '---:', '---:');

  const rows = curve.points.map((point) => {
    const cells = [String(point.taskIndex), String(point.runs), pct(point.passRate)];
    if (showLocal) cells.push(formatOptionalPct(point.taskLocalPassRate));
    cells.push(
      usd(point.meanCostUsd),
      String(Math.round(point.meanFirstTurnInputTokens)),
      String(Math.round(point.meanDurationMs)),
      String(point.artifactsCreated),
      String(point.artifactsInvoked),
    );
    return `| ${cells.join(' | ')} |`;
  });
  return [
    `### ${curve.harness}`,
    '',
    `Trend \`t=1 -> t=N\`: pass rate ${pct(curve.firstTaskPassRate)} -> ${pct(curve.lastTaskPassRate)} (${signedPp(curve.deltaPassRate)}), mean USD ${usd(curve.firstTaskMeanCostUsd)} -> ${usd(curve.lastTaskMeanCostUsd)}.`,
    '',
    `| ${headers.join(' | ')} |`,
    `| ${align.join(' | ')} |`,
    ...rows,
    '',
  ];
}

function formatTopErrorCategories(categories: Record<string, number>): string {
  const entries = Object.entries(categories)
    .filter(([, count]) => count > 0)
    .sort(([keyA, countA], [keyB, countB]) => countB - countA || keyA.localeCompare(keyB))
    .slice(0, 3);
  if (entries.length === 0) return 'none';
  return entries.map(([category, count]) => `${category} (${count})`).join(', ');
}

function hasTimingDiagnostics(rows: readonly HarnessMetricsSummary[]): boolean {
  return rows.some(({ diagnostics }) => diagnostics.medianBootMs !== null || diagnostics.medianLlmWaitMs !== null || diagnostics.medianToolExecMs !== null);
}

function renderDiagnosticsRow(row: HarnessMetricsSummary, includeTimings: boolean): string {
  const d = row.diagnostics;
  const cells = [
    row.harness,
    String(d.toolCallsTotal),
    String(d.toolErrorsTotal),
    pct(d.toolErrorRate),
    formatOptionalInt(d.tokensPerPass),
    formatOptionalUsd(d.usdPerPass),
  ];
  if (includeTimings) {
    cells.push(formatOptionalInt(d.medianBootMs), formatOptionalInt(d.medianLlmWaitMs), formatOptionalInt(d.medianToolExecMs));
  }
  cells.push(
    String(d.retriesTotal),
    String(d.reworkLoopsTotal),
    formatOptionalPct(d.reworkEfficacyRate),
    formatOptionalPct(d.crossTaskReuseRate),
    formatTopErrorCategories(d.errorCategories),
  );
  return `| ${cells.join(' | ')} |`;
}

function renderDiagnosticsSection(rows: readonly HarnessMetricsSummary[]): string[] {
  if (rows.length === 0) return ['_No runs recorded._'];
  const includeTimings = hasTimingDiagnostics(rows);
  const headers = ['Harness', 'Tool Calls', 'Tool Errors', 'Tool Error %', 'Tokens / Pass', 'USD / Pass'];
  const align = ['---', '---:', '---:', '---:', '---:', '---:'];
  if (includeTimings) {
    headers.push('Median Boot ms', 'Median LLM ms', 'Median Tool ms');
    align.push('---:', '---:', '---:');
  }
  headers.push('Retries', 'Rework Loops', 'Rework Eff.', 'Cross-Task Reuse', 'Top Error Categories');
  align.push('---:', '---:', '---:', '---:', '---');

  return [`| ${headers.join(' | ')} |`, `| ${align.join(' | ')} |`, ...rows.map((row) => renderDiagnosticsRow(row, includeTimings))];
}

function renderAmortizationSection(curves: readonly HarnessAmortizationCurve[]): string[] {
  if (curves.length === 0) return ['_No Layer 2 stateful multi-task runs recorded._'];
  return curves.flatMap((curve) => renderAmortizationCurve(curve));
}

export function renderMarkdownReport(summary: AnalysisSummary): string {
  const allHarnesses = [...summary.controlledSameModel, ...summary.endToEndProduct];
  const lines: string[] = [
    '# Lilka Harness Benchmark Report',
    '',
    `- Generated: ${summary.generatedAt}`,
    `- Total Runs: ${summary.totalRuns} (repeats k = ${summary.repeatsK})`,
    `- Budget Check: Total ${usd(summary.budget.observedTotalUsd)} / ${usd(summary.budget.maxUsdTotal)} (${budgetBadge(summary.budget.withinTotalBudget)}) | Max Task ${usd(summary.budget.observedMaxRunUsd)} / ${usd(summary.budget.maxUsdPerTask)} (${budgetBadge(summary.budget.withinPerTaskBudget)})`,
    '',
    '## Controlled Same-Model Comparison',
    '',
    'Harnesses evaluated on the identical model, provider endpoint, and container constraints (`lilka-meta`, `claude-code`, `goose`, `opencode`, `codex`, `gemini-cli`).',
    '',
    ...renderHarnessTable(summary.controlledSameModel, summary.repeatsK),
    '',
    '## End-to-End Product Comparison',
    '',
    'Reported separately because end-to-end products (such as `cursor-cli`) bundle proprietary indexing and model routing.',
    '',
    ...renderHarnessTable(summary.endToEndProduct, summary.repeatsK),
    '',
    '## Multi-Model × Harness Pareto Frontier',
    '',
    ...renderParetoMarkdownSection(summary.pareto),
    '',
    '## Diagnostic Bottlenecks & Error Taxonomy',
    '',
    ...renderDiagnosticsSection(allHarnesses),
    '',
    '## Self-Authoring ROI & Utilization (`lilka-meta` vs Same-Model Peer)',
    '',
    ...renderSelfAuthoringRoiSection(summary.selfAuthoringRoi),
    '',
    '## Layer 2 Amortization Curve (`t = 1..N`)',
    '',
    ...renderAmortizationSection(summary.amortizationCurves),
  ];

  return `${lines.join('\n').trimEnd()}\n`;
}

function isSupportedRunFile(absPath: string): boolean {
  return absPath.endsWith('.json') || absPath.endsWith('.jsonl') || absPath.endsWith('.ndjson');
}

function collectJsonFiles(inputPaths: readonly string[]): string[] {
  const files: string[] = [];
  const visit = (target: string): void => {
    const abs = path.resolve(target);
    if (!existsSync(abs)) return;
    const stats = statSync(abs);
    if (stats.isFile() && isSupportedRunFile(abs)) {
      files.push(abs);
      return;
    }
    if (stats.isDirectory()) {
      for (const entry of readdirSync(abs, { withFileTypes: true })) {
        visit(path.join(abs, entry.name));
      }
    }
  };
  for (const inputPath of inputPaths) visit(inputPath);
  return files.sort();
}

function parseJsonlPayloads(content: string): unknown[] {
  const payloads: unknown[] = [];
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      payloads.push(JSON.parse(trimmed));
    } catch {
      // Skip malformed JSONL lines cleanly.
    }
  }
  return payloads;
}

function loadRunRecordsFromFile(file: string): NormalizedRunRecord[] {
  try {
    const raw = readFileSync(file, 'utf8');
    if (file.endsWith('.jsonl') || file.endsWith('.ndjson')) {
      return parseJsonlPayloads(raw).flatMap((payload) => normalizeInputPayload(payload));
    }
    return normalizeInputPayload(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function loadRunRecordsFromPaths(inputPaths: readonly string[]): NormalizedRunRecord[] {
  const runFiles = collectJsonFiles(inputPaths);
  return runFiles.flatMap((file) => loadRunRecordsFromFile(file));
}

export function analyzeHistory(reportsDir: string, config: BenchmarkConfig, options?: AnalysisOptions & { excludeDir?: string }): HistorySummary {
  return analyzeHistoryCore(reportsDir, config, { loadRunRecordsFromPaths, analyzeRuns, computePareto }, options);
}

export function writeAnalysisArtifacts(summary: AnalysisSummary, outDir: string): { summaryJsonPath: string; reportMdPath: string; dashboardHtmlPath: string } {
  const resolvedOut = path.resolve(outDir);
  mkdirSync(resolvedOut, { recursive: true });
  const summaryJsonPath = path.join(resolvedOut, 'summary.json');
  const reportMdPath = path.join(resolvedOut, 'report.md');
  const dashboardHtmlPath = path.join(resolvedOut, 'dashboard.html');
  writeFileSync(summaryJsonPath, `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
  writeFileSync(reportMdPath, renderMarkdownReport(summary), 'utf8');
  writeFileSync(dashboardHtmlPath, renderDashboardHtml({ summary }), 'utf8');
  return { summaryJsonPath, reportMdPath, dashboardHtmlPath };
}

interface ParsedAnalyzeCliArgs {
  inputs: string[];
  historyDir?: string;
  configPath: string;
  outDir: string;
  repeatsK?: number;
}

const ANALYZE_CLI_FLAG_HANDLERS: Record<string, (state: ParsedAnalyzeCliArgs, value: string) => void> = {
  '--input': (state, value) => {
    state.inputs.push(value);
  },
  '--history': (state, value) => {
    state.historyDir = value;
  },
  '--config': (state, value) => {
    state.configPath = value;
  },
  '--out-dir': (state, value) => {
    state.outDir = value;
  },
  '--repeats-k': (state, value) => {
    state.repeatsK = Number.parseInt(value, 10);
  },
};

function parseCliArgs(argv: readonly string[]): ParsedAnalyzeCliArgs {
  const state: ParsedAnalyzeCliArgs = {
    inputs: [],
    configPath: 'test/benchmarks/config.yaml',
    outDir: 'test/benchmarks/results',
  };

  for (let i = 0; i < argv.length; i++) {
    const handler = ANALYZE_CLI_FLAG_HANDLERS[argv[i]];
    const next = argv[i + 1];
    if (!handler || !next) continue;
    handler(state, next);
    i += 1;
  }

  return state;
}

async function runCli(argv: readonly string[]): Promise<void> {
  const parsed = parseCliArgs(argv);
  const config = loadBenchmarkConfig(parsed.configPath);

  if (parsed.historyDir) {
    const history = analyzeHistory(parsed.historyDir, config, { repeatsK: parsed.repeatsK, excludeDir: parsed.outDir });
    const { leaderboardMdPath, dashboardHtmlPath, historyJsonPath } = writeHistoryArtifacts(history, parsed.outDir);
    console.info(`Wrote ${leaderboardMdPath}, ${dashboardHtmlPath}, and ${historyJsonPath} (${history.snapshots.length} snapshots analyzed).`);
    return;
  }

  if (parsed.inputs.length === 0) {
    console.error(
      'Usage: bun run test/benchmarks/analyze.ts (--input <file-or-dir> [...] | --history <reportsDir>) [--config test/benchmarks/config.yaml] [--out-dir <dir>] [--repeats-k <k>]',
    );
    process.exit(1);
  }
  const records = loadRunRecordsFromPaths(parsed.inputs);
  const summary = analyzeRuns(records, config, { repeatsK: parsed.repeatsK });
  const { summaryJsonPath, reportMdPath, dashboardHtmlPath } = writeAnalysisArtifacts(summary, parsed.outDir);
  console.info(`Wrote ${summaryJsonPath}, ${reportMdPath}, and ${dashboardHtmlPath} (${records.length} runs analyzed).`);
}

if (import.meta.main) {
  void runCli(process.argv.slice(2)).catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
