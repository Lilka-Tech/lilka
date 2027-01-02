import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { type BenchmarkConfig, loadBenchmarkConfig, loadRunRecordsFromPaths, type NormalizedRunRecord, normalizeInputPayload } from '../analyze';
import { type BinaryProbeStatus, type PreflightReport, runPreflight } from './preflight';
import { renderParetoThesisReport } from './report';
import { computeRecordCostUsd, evaluateThesisVerdict } from './statistics';
import {
  DEFAULT_PARETO_HARNESSES,
  DEFAULT_TIER_CANDIDATES,
  isModelTier,
  MODEL_TIERS,
  type ModelTier,
  type ParetoCellState,
  type ParetoCheckpoint,
  type ParetoCombinedOutput,
  type ParetoExperimentConfig,
  type ParetoNormalizedRunRecord,
  type ParetoSelfAuthoringDetail,
  type ParetoSuiteTarget,
  resolveSuiteDescriptor,
  type SuiteDescriptor,
} from './types';

export interface CellExecutionInput {
  cell: ParetoCellState;
  descriptor: SuiteDescriptor;
  config: ParetoExperimentConfig;
  benchmarkConfig: BenchmarkConfig;
  outDir: string;
}

export interface CellExecutionOutput {
  records: ParetoNormalizedRunRecord[];
  rawReportPath?: string;
  error?: string | null;
}

export type CellExecutor = (input: CellExecutionInput) => Promise<CellExecutionOutput>;

export interface ParetoRunResult {
  mode: 'preflight_only' | 'dry_run' | 'executed';
  outDir: string;
  preflight: PreflightReport;
  checkpoint?: ParetoCheckpoint;
  combinedPath?: string;
  reportPath?: string;
  checkpointPath?: string;
  dryRunPlanPath?: string;
}

export interface RunParetoMatrixDependencies {
  executor?: CellExecutor;
  preflightRunner?: typeof runPreflight;
  probeBinaryImpl?: (binary: string) => BinaryProbeStatus;
  baselinesDir?: string;
  env?: NodeJS.ProcessEnv;
  envLocalPath?: string;
  logger?: (line: string) => void;
}

function roundUsd(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function parseRawCliFlags(argv: readonly string[]): Record<string, string | boolean> {
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const eq = token.indexOf('=');
    if (eq > 2) {
      flags[token.slice(2, eq)] = token.slice(eq + 1);
      continue;
    }
    const key = token.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) {
      flags[key] = true;
    } else {
      flags[key] = next;
      i += 1;
    }
  }
  return flags;
}

function parseTiersFlag(raw: string | boolean | undefined): ModelTier[] {
  if (typeof raw !== 'string' || !raw.trim()) return [...MODEL_TIERS];
  const parsed = raw
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(isModelTier);
  return parsed.length > 0 ? [...new Set(parsed)] : [...MODEL_TIERS];
}

function parseModelOverridesFlag(raw: string | boolean | undefined): Partial<Record<ModelTier, string>> {
  if (typeof raw !== 'string' || !raw.trim()) return {};
  const result: Partial<Record<ModelTier, string>> = {};
  for (const part of raw.split(',')) {
    const [tierRaw, modelRaw] = part.split('=').map((item) => item.trim());
    if (tierRaw && modelRaw && isModelTier(tierRaw)) {
      result[tierRaw] = modelRaw;
    }
  }
  return result;
}

function parsePositiveNumber(raw: string | boolean | undefined, fallback: number): number {
  if (typeof raw !== 'string') return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseNonNegativeNumber(raw: string | boolean | undefined, fallback: number): number {
  if (typeof raw !== 'string') return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function isUncappedBudget(limit: number): boolean {
  return !Number.isFinite(limit) || limit <= 0;
}

function parseOptionalPositiveInt(raw: string | boolean | undefined): number | undefined {
  if (typeof raw !== 'string') return undefined;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function parseHarnessesFlag(raw: string | boolean | undefined): string[] {
  if (typeof raw !== 'string' || !raw.trim()) return [...DEFAULT_PARETO_HARNESSES];
  const parsed = raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  return parsed.length > 0 ? parsed : [...DEFAULT_PARETO_HARNESSES];
}

function parseParetoBudgetFlags(
  flags: Record<string, string | boolean>,
  baseConfig: BenchmarkConfig | null,
): { maxUsdTotal: number; maxUsdPerCell: number; maxUsdPerTask?: number } {
  const noBudgetLimit = flags['no-budget-limit'] === true || flags['no-budget-limit'] === 'true';
  if (noBudgetLimit) return { maxUsdTotal: 0, maxUsdPerCell: 0, maxUsdPerTask: undefined };
  const maxUsdTotal = parseNonNegativeNumber(flags['max-usd'], baseConfig?.budget.maxUsdTotal ?? 25);
  const maxUsdPerCell = parseNonNegativeNumber(flags['max-usd-per-cell'], maxUsdTotal);
  const maxUsdPerTask = isUncappedBudget(maxUsdTotal) ? undefined : baseConfig?.budget.maxUsdPerTask;
  return { maxUsdTotal, maxUsdPerCell, maxUsdPerTask };
}

function parseParetoTimeoutMs(flags: Record<string, string | boolean>, baseConfig: BenchmarkConfig | null): number {
  if (flags['no-timeout'] === true || flags['no-timeout'] === 'true') return 0;
  const fallbackMs = (baseConfig?.budget.defaultTimeoutSec ?? 300) * 1000;
  return Math.trunc(parseNonNegativeNumber(flags['timeout-ms'], fallbackMs));
}

function parseOutDirFlag(flags: Record<string, string | boolean>, resume: boolean): string {
  if (typeof flags.out === 'string' && flags.out.trim()) return path.resolve(flags.out.trim());
  const defaultOut = resume ? 'test/benchmarks/reports/pareto-latest' : `test/benchmarks/reports/pareto-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  return path.resolve(defaultOut);
}

export function parseParetoCliArgs(argv: readonly string[]): ParetoExperimentConfig {
  const flags = parseRawCliFlags(argv);
  const configPath = typeof flags.config === 'string' ? flags.config : 'test/benchmarks/config.yaml';
  const baseConfig = existsSync(path.resolve(configPath)) ? loadBenchmarkConfig(configPath) : null;
  const suite = (typeof flags.suite === 'string' && flags.suite.trim() ? flags.suite.trim() : 'hard-stateful') as ParetoSuiteTarget;
  const resume = flags.resume === true;

  return {
    suite,
    tiers: parseTiersFlag(flags.tiers),
    modelOverrides: parseModelOverridesFlag(flags.models),
    harnesses: parseHarnessesFlag(flags.harnesses),
    repeats: Math.max(1, Math.trunc(parsePositiveNumber(flags.repeats, 1))),
    budget: parseParetoBudgetFlags(flags, baseConfig),
    maxTasks: parseOptionalPositiveInt(flags['max-tasks']),
    timeoutMs: parseParetoTimeoutMs(flags, baseConfig),
    configPath,
    outDir: parseOutDirFlag(flags, resume),
    dryRun: flags['dry-run'] === true,
    preflightOnly: flags['preflight-only'] === true,
    resume,
    forceRerun: flags['force-rerun'] === true,
    skipLiveProbe: flags['skip-live-probe'] === true,
  };
}

function writeJsonAtomic(filePath: string, payload: unknown): void {
  mkdirSync(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  writeFileSync(tempPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  renameSync(tempPath, filePath);
}

function extractSingleArtifactPath(item: unknown): string | null {
  if (typeof item === 'string') return item.trim() || null;
  if (!item || typeof item !== 'object') return null;
  const rec = item as Record<string, unknown>;
  const candidate = typeof rec.path === 'string' ? rec.path : typeof rec.name === 'string' ? rec.name : '';
  return candidate.trim() || null;
}

function asArtifactPaths(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return val.map(extractSingleArtifactPath).filter((p): p is string => p !== null);
}

function extractSelfAuthoringDetail(raw: unknown): ParetoSelfAuthoringDetail | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const sa = raw as Record<string, unknown>;
  const asStrings = (val: unknown): string[] => (Array.isArray(val) ? val.filter((item): item is string => typeof item === 'string') : []);
  return {
    created: asArtifactPaths(sa.created),
    modified: asArtifactPaths(sa.modified),
    invokedCreatedTools: asStrings(sa.invokedCreatedTools),
    triggeredCreatedHooks: asStrings(sa.triggeredCreatedHooks),
  };
}

function resolveLocalPassed(rawObj: Record<string, unknown>, fallback: boolean | undefined): boolean | undefined {
  if (typeof rawObj.localPassed === 'boolean') return rawObj.localPassed;
  if (typeof rawObj.taskLocalPassed === 'boolean') return rawObj.taskLocalPassed;
  return fallback;
}

function buildParetoRecord(rec: NormalizedRunRecord, rawObj: Record<string, unknown>, cell: ParetoCellState): ParetoNormalizedRunRecord {
  return {
    ...rec,
    harness: rec.harness || cell.harness,
    model: rec.model || cell.model,
    provider: rec.provider || 'google',
    repeatIndex: cell.repeat,
    tier: cell.tier,
    cellId: cell.cellId,
    localPassed: resolveLocalPassed(rawObj, rec.taskLocalPassed),
    selfAuthoring: extractSelfAuthoringDetail(rawObj.selfAuthoring),
  };
}

function enrichRawRecordsForCell(rawPayloads: readonly unknown[], cell: ParetoCellState, descriptor: SuiteDescriptor): ParetoNormalizedRunRecord[] {
  const results: ParetoNormalizedRunRecord[] = [];
  for (const item of rawPayloads) {
    const normalizedList = normalizeInputPayload(item, {
      harness: cell.harness,
      layer: descriptor.layer,
      dataset: descriptor.id,
    });
    const rawObj = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
    for (const rec of normalizedList) {
      results.push(buildParetoRecord(rec, rawObj, cell));
    }
  }
  return results;
}

const DEFAULT_BASELINES_DIR = 'test/benchmarks/baselines';

function isFreshOnlyLilkaHarness(harness: string): boolean {
  return harness === 'lilka-meta' || harness.startsWith('lilka-');
}

function buildBaselineCandidatePaths(baselinesDir: string, descriptor: SuiteDescriptor, model: string, harness: string): string[] {
  const root = path.resolve(baselinesDir);
  const suiteIds = new Set<string>([descriptor.harborSuite ?? descriptor.id, descriptor.id]);
  if (descriptor.id.includes('/')) suiteIds.add(path.basename(path.dirname(descriptor.id)));

  const modelCandidates = new Set<string>([model]);
  if (model.includes('/')) modelCandidates.add(model.split('/').slice(1).join('/'));

  const paths: string[] = [];
  for (const suiteId of suiteIds) {
    for (const modelKey of modelCandidates) {
      const candidate = path.resolve(root, suiteId, modelKey, `${harness}.json`);
      if (candidate.startsWith(`${root}${path.sep}`)) paths.push(candidate);
    }
  }
  return paths;
}

function resolveBaselineCachePath(baselinesDir: string, descriptor: SuiteDescriptor, model: string, harness: string): string | null {
  for (const candidate of buildBaselineCandidatePaths(baselinesDir, descriptor, model, harness)) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

function extractBaselineRawItems(parsed: unknown): unknown[] {
  if (Array.isArray(parsed)) return parsed;
  if (!parsed || typeof parsed !== 'object') return [];
  const obj = parsed as Record<string, unknown>;
  if (Array.isArray(obj.runs)) return obj.runs;
  if (Array.isArray(obj.results)) return obj.results;
  if (Array.isArray(obj.trials)) return obj.trials;
  return [];
}

function selectBaselineRecords(
  records: readonly ParetoNormalizedRunRecord[],
  cell: ParetoCellState,
  maxTasks: number | undefined,
  requiredRuns: number,
): ParetoNormalizedRunRecord[] | null {
  const matchingHarness = records.filter((rec) => rec.harness === cell.harness);
  const pool = matchingHarness.length > 0 ? matchingHarness : [...records];
  const byRepeat = pool.filter((rec) => rec.repeatIndex === cell.repeat);
  const chosen = byRepeat.length >= requiredRuns ? byRepeat : pool;
  if (chosen.length < requiredRuns) return null;

  const ordered = maxTasks && chosen.length > maxTasks ? [...chosen].sort((a, b) => (a.taskIndex ?? 0) - (b.taskIndex ?? 0)).slice(0, maxTasks) : chosen;
  return ordered.map((rec) => ({
    ...rec,
    harness: cell.harness,
    model: rec.model || cell.model,
    tier: cell.tier,
    cellId: cell.cellId,
    repeatIndex: cell.repeat,
  }));
}

function tryLoadBaselineCache(params: {
  baselinesDir: string;
  cell: ParetoCellState;
  descriptor: SuiteDescriptor;
  config: ParetoExperimentConfig;
}): { cachePath: string; records: ParetoNormalizedRunRecord[] } | null {
  const { baselinesDir, cell, descriptor, config } = params;
  if (config.forceRerun || isFreshOnlyLilkaHarness(cell.harness)) return null;

  const cachePath = resolveBaselineCachePath(baselinesDir, descriptor, cell.model, cell.harness);
  if (!cachePath) return null;

  try {
    const raw = JSON.parse(readFileSync(cachePath, 'utf8'));
    const rawItems = extractBaselineRawItems(raw);
    const enriched = enrichRawRecordsForCell(rawItems, cell, descriptor);
    const requiredRuns = config.maxTasks && config.maxTasks > 0 ? config.maxTasks : descriptor.defaultTasks;
    const selected = selectBaselineRecords(enriched, cell, config.maxTasks, requiredRuns);
    return selected ? { cachePath, records: selected } : null;
  } catch {
    return null;
  }
}

async function runSubprocess(command: readonly string[], cwd: string): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  const proc = Bun.spawn([...command], {
    cwd,
    env: process.env,
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [stdout, stderr, exitCode] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  return { exitCode, stdout, stderr };
}

async function executeStatefulCell(input: CellExecutionInput): Promise<CellExecutionOutput> {
  const { cell, descriptor, config, outDir } = input;
  const reportName = path.join('pareto-cells', path.basename(outDir), cell.safeId);
  const command = [
    'bun',
    'run',
    'test/benchmarks/adapters/multi-harness-runner.ts',
    '--harnesses',
    cell.harness,
    '--model',
    cell.model,
    '--suite',
    descriptor.suitePath ?? 'test/benchmarks/suites/hard-stateful/suite.ts',
    '--report-name',
    reportName,
    '--timeout-ms',
    String(config.timeoutMs),
  ];
  if (config.maxTasks) command.push('--max-tasks', String(config.maxTasks));

  const outcome = await runSubprocess(command, process.cwd());
  const rawReportPath = path.resolve('test/benchmarks/reports', reportName, 'pilot-results.json');
  if (!existsSync(rawReportPath)) {
    return {
      records: [],
      rawReportPath,
      error: outcome.stderr.trim() || outcome.stdout.trim() || `Stateful runner exited ${outcome.exitCode} without pilot-results.json`,
    };
  }
  const parsed = JSON.parse(readFileSync(rawReportPath, 'utf8')) as { runs?: unknown[] };
  const rawRuns = Array.isArray(parsed.runs) ? parsed.runs : [];
  const records = enrichRawRecordsForCell(rawRuns, cell, descriptor);
  return {
    records,
    rawReportPath,
    error: outcome.exitCode === 0 ? null : `Runner exited with code ${outcome.exitCode}`,
  };
}

export function buildHarborCellCommand(input: {
  cell: ParetoCellState;
  descriptor: SuiteDescriptor;
  config: ParetoExperimentConfig;
  harborRunnerPath: string;
  jobsDir: string;
  reportFile: string;
}): string[] {
  const { cell, descriptor, config, harborRunnerPath, jobsDir, reportFile } = input;
  const command = [
    'bun',
    'run',
    harborRunnerPath,
    '--manifest',
    descriptor.harborSuite ?? descriptor.id,
    '--harnesses',
    cell.harness,
    '--model',
    cell.model,
    '--repeats-k',
    '1',
    '--jobs-dir',
    jobsDir,
    '--out',
    reportFile,
    '--timeout-ms',
    String(config.timeoutMs),
  ];
  if (isUncappedBudget(config.budget.maxUsdTotal)) {
    command.push('--max-usd-total', '0');
  } else if (!isUncappedBudget(config.budget.maxUsdPerCell)) {
    command.push('--max-usd-total', String(config.budget.maxUsdPerCell));
  }
  if (config.maxTasks) command.push('--max-tasks', String(config.maxTasks));
  return command;
}

async function executeHarborCell(input: CellExecutionInput): Promise<CellExecutionOutput> {
  const { cell, descriptor, config, outDir } = input;
  const harborRunnerPath = path.resolve('test/benchmarks/harbor/run-harbor-suite.ts');
  if (!existsSync(harborRunnerPath)) {
    return {
      records: [],
      error: `Harbor runner not found at ${harborRunnerPath}`,
    };
  }
  const cellOutDir = path.join(outDir, 'harbor-raw', cell.safeId);
  const reportFile = path.join(cellOutDir, 'harbor-report.json');
  const jobsDir = path.join(cellOutDir, 'jobs');
  mkdirSync(cellOutDir, { recursive: true });
  const command = buildHarborCellCommand({ cell, descriptor, config, harborRunnerPath, jobsDir, reportFile });

  const outcome = await runSubprocess(command, process.cwd());
  const baseRecords = existsSync(reportFile) ? loadRunRecordsFromPaths([reportFile]) : loadRunRecordsFromPaths([cellOutDir]);
  const records: ParetoNormalizedRunRecord[] = baseRecords.map((rec) => ({
    ...rec,
    harness: rec.harness || cell.harness,
    model: rec.model || cell.model,
    provider: rec.provider || 'google',
    repeatIndex: cell.repeat,
    tier: cell.tier,
    cellId: cell.cellId,
  }));
  return {
    records,
    rawReportPath: cellOutDir,
    error: outcome.exitCode === 0 ? null : outcome.stderr.trim().slice(0, 400) || `Harbor runner exited ${outcome.exitCode}`,
  };
}

export const defaultCellExecutor: CellExecutor = async (input) => {
  if (input.descriptor.runner === 'harbor') return executeHarborCell(input);
  return executeStatefulCell(input);
};

function buildInitialCheckpoint(config: ParetoExperimentConfig, preflight: PreflightReport): ParetoCheckpoint {
  const now = new Date().toISOString();
  const tiers: Partial<Record<ModelTier, string>> = {};
  for (const tier of config.tiers) {
    tiers[tier] = preflight.tiers[tier].selectedModel ?? DEFAULT_TIER_CANDIDATES[tier][0];
  }
  const cells: ParetoCellState[] = preflight.costEstimate.cells.map((plan) => ({
    ...plan,
    status: 'pending',
    actualCostUsd: 0,
    runCount: 0,
    passedCount: 0,
    error: null,
  }));
  return {
    schemaVersion: 1,
    createdAt: now,
    updatedAt: now,
    suite: config.suite,
    tiers,
    harnesses: [...config.harnesses],
    repeats: config.repeats,
    budget: { ...config.budget },
    spentUsd: 0,
    haltedByBudget: false,
    haltReason: null,
    cells,
  };
}

function loadOrInitCheckpoint(checkpointPath: string, config: ParetoExperimentConfig, preflight: PreflightReport): ParetoCheckpoint {
  if (config.resume && existsSync(checkpointPath)) {
    const loaded = JSON.parse(readFileSync(checkpointPath, 'utf8')) as ParetoCheckpoint;
    loaded.budget = { ...config.budget };
    loaded.haltedByBudget = false;
    loaded.haltReason = null;
    for (const cell of loaded.cells) {
      if (cell.status === 'running' || cell.status === 'skipped_budget') {
        cell.status = 'pending';
        cell.error = null;
      }
    }
    return loaded;
  }
  return buildInitialCheckpoint(config, preflight);
}

function collectCompletedRecords(checkpoint: ParetoCheckpoint): ParetoNormalizedRunRecord[] {
  const all: ParetoNormalizedRunRecord[] = [];
  for (const cell of checkpoint.cells) {
    if (!cell.recordsPath || !existsSync(cell.recordsPath)) continue;
    try {
      const parsed = JSON.parse(readFileSync(cell.recordsPath, 'utf8')) as ParetoNormalizedRunRecord[];
      if (Array.isArray(parsed)) all.push(...parsed);
    } catch {
      // Ignore corrupt cell artifact cleanly; checkpoint remains valid.
    }
  }
  return all;
}

function emitOutputs(checkpoint: ParetoCheckpoint, outDir: string, benchmarkConfig: BenchmarkConfig): { combinedPath: string; reportPath: string } {
  const runs = collectCompletedRecords(checkpoint);
  const combined: ParetoCombinedOutput = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    suite: checkpoint.suite,
    tiers: checkpoint.tiers,
    harnesses: checkpoint.harnesses,
    repeats: checkpoint.repeats,
    budget: {
      maxUsdTotal: checkpoint.budget.maxUsdTotal,
      maxUsdPerCell: checkpoint.budget.maxUsdPerCell,
      spentUsd: roundUsd(checkpoint.spentUsd),
      haltedByBudget: checkpoint.haltedByBudget,
    },
    runs,
  };

  const evaluation = evaluateThesisVerdict(runs, { repeatsK: checkpoint.repeats, config: benchmarkConfig });
  const combinedPath = path.join(outDir, 'pareto-combined.json');
  const reportPath = path.join(outDir, 'pareto-thesis-report.md');
  writeJsonAtomic(combinedPath, combined);
  writeFileSync(reportPath, renderParetoThesisReport(combined, evaluation), 'utf8');
  return { combinedPath, reportPath };
}

function markRemainingSkippedBudget(cells: ParetoCellState[], fromIndex: number, reason: string): void {
  for (let i = fromIndex; i < cells.length; i++) {
    if (cells[i].status === 'pending') {
      cells[i].status = 'skipped_budget';
      cells[i].error = reason;
    }
  }
}

function checkCellBudget(checkpoint: ParetoCheckpoint, cell: ParetoCellState): { allowed: boolean; haltMatrix: boolean; reason?: string } {
  if (!isUncappedBudget(checkpoint.budget.maxUsdTotal) && checkpoint.spentUsd + cell.estimatedCostUsd > checkpoint.budget.maxUsdTotal) {
    return {
      allowed: false,
      haltMatrix: true,
      reason: `Projected spend ($${(checkpoint.spentUsd + cell.estimatedCostUsd).toFixed(4)}) exceeds maxUsdTotal ($${checkpoint.budget.maxUsdTotal.toFixed(4)})`,
    };
  }
  if (!isUncappedBudget(checkpoint.budget.maxUsdPerCell) && cell.estimatedCostUsd > checkpoint.budget.maxUsdPerCell) {
    return {
      allowed: false,
      haltMatrix: false,
      reason: `Estimated cell cost ($${cell.estimatedCostUsd.toFixed(4)}) exceeds maxUsdPerCell ($${checkpoint.budget.maxUsdPerCell.toFixed(4)})`,
    };
  }
  return { allowed: true, haltMatrix: false };
}

function formatTierSummaryLine(tier: ModelTier, res: PreflightReport['tiers'][ModelTier]): string {
  const liveLabel = res.liveVerified ? 'HTTP 200' : `NO (${res.httpStatus ?? 'unprobed'})`;
  return `  - ${tier.padEnd(9)} -> ${res.selectedModel ?? 'NONE'} | live=${liveLabel} | $${res.pricing.inputPer1m}/$${res.pricing.outputPer1m} per 1M | ${res.reason}`;
}

function formatBinarySummaryLine(bin: PreflightReport['binaries'][number]): string {
  let status = 'missing';
  if (bin.available) status = bin.daemonReady === false ? 'installed (daemon down)' : 'ready';
  const versionSuffix = bin.version ? ` [${bin.version}]` : '';
  return `  - ${bin.name.padEnd(9)} : ${status}${versionSuffix}`;
}

export function formatPreflightSummary(preflight: PreflightReport): string {
  const apiText = preflight.apiKeyPresent ? `present (${preflight.apiKeySource})` : 'MISSING';
  const errSuffix = preflight.catalogError ? ` (error: ${preflight.catalogError})` : '';
  const suiteText = preflight.suiteReady ? 'yes' : `no (${preflight.suiteReadinessNote ?? 'unknown'})`;
  const est = preflight.costEstimate;
  return [
    '=== Pareto Matrix Preflight ===',
    `API Key: ${apiText}`,
    `Gemini /v1beta/models catalog: ${preflight.catalogCount} text models${errSuffix}`,
    '',
    'Resolved Model Tiers:',
    ...MODEL_TIERS.map((tier) => formatTierSummaryLine(tier, preflight.tiers[tier])),
    '',
    'Local Environment Binaries:',
    ...preflight.binaries.map(formatBinarySummaryLine),
    '',
    `Suite Ready: ${suiteText}`,
    `Estimated Matrix Cost (${est.cellCount} cells × ${est.tasksPerCell} tasks): expected $${est.totalExpectedUsd.toFixed(4)} | worst-case $${est.totalWorstCaseUsd.toFixed(4)}`,
  ].join('\n');
}

function loadBenchmarkConfigFallback(configPath: string): BenchmarkConfig {
  if (existsSync(path.resolve(configPath))) return loadBenchmarkConfig(configPath);
  return {
    version: 1,
    models: {},
    budget: { maxUsdPerTask: 2.5, maxUsdTotal: 150, repeatsK: 3, pilotTasks: 5, defaultTimeoutSec: 900 },
    harnesses: {},
  };
}

function writeDryRunPlan(config: ParetoExperimentConfig, preflight: PreflightReport): string {
  const dryRunPlanPath = path.join(config.outDir, 'pareto-dry-run-plan.json');
  writeJsonAtomic(dryRunPlanPath, {
    generatedAt: new Date().toISOString(),
    suite: config.suite,
    budget: config.budget,
    tiers: Object.fromEntries(config.tiers.map((tier) => [tier, preflight.tiers[tier].selectedModel])),
    costEstimate: preflight.costEstimate,
  });
  return dryRunPlanPath;
}

function recordCachedBaselineCell(params: {
  cell: ParetoCellState;
  checkpoint: ParetoCheckpoint;
  checkpointPath: string;
  config: ParetoExperimentConfig;
  cachePath: string;
  records: ParetoNormalizedRunRecord[];
  log: (line: string) => void;
}): void {
  const { cell, checkpoint, checkpointPath, config, cachePath, records, log } = params;
  const now = new Date().toISOString();
  const recordsPath = path.join(config.outDir, 'cells', `${cell.safeId}.json`);
  writeJsonAtomic(recordsPath, records);

  cell.status = 'completed';
  cell.fromBaselineCache = true;
  cell.actualCostUsd = 0;
  cell.recordsPath = recordsPath;
  cell.rawReportPath = cachePath;
  cell.runCount = records.length;
  cell.passedCount = records.filter((rec) => rec.passed).length;
  cell.startedAt = now;
  cell.finishedAt = now;
  cell.error = null;

  checkpoint.updatedAt = now;
  writeJsonAtomic(checkpointPath, checkpoint);
  log(`[pareto] Loaded cached baseline ${cell.cellId} (${records.length} runs, $0 incremental spend) <- ${cachePath}`);
}

async function executeAndRecordCell(params: {
  cell: ParetoCellState;
  checkpoint: ParetoCheckpoint;
  checkpointPath: string;
  descriptor: SuiteDescriptor;
  config: ParetoExperimentConfig;
  benchmarkConfig: BenchmarkConfig;
  executor: CellExecutor;
  log: (line: string) => void;
}): Promise<void> {
  const { cell, checkpoint, checkpointPath, descriptor, config, benchmarkConfig, executor, log } = params;
  cell.status = 'running';
  cell.startedAt = new Date().toISOString();
  checkpoint.updatedAt = cell.startedAt;
  writeJsonAtomic(checkpointPath, checkpoint);
  const budgetLabel = isUncappedBudget(checkpoint.budget.maxUsdTotal) ? 'unlimited' : `$${checkpoint.budget.maxUsdTotal.toFixed(2)}`;
  log(`[pareto] Running ${cell.cellId} (spent=$${checkpoint.spentUsd.toFixed(4)} / ${budgetLabel})`);

  const outcome = await executor({ cell, descriptor, config, benchmarkConfig, outDir: config.outDir });
  const actualCellUsd = roundUsd(outcome.records.reduce((acc, rec) => acc + computeRecordCostUsd(rec, benchmarkConfig), 0));
  const recordsPath = path.join(config.outDir, 'cells', `${cell.safeId}.json`);
  writeJsonAtomic(recordsPath, outcome.records);

  cell.actualCostUsd = actualCellUsd;
  cell.fromBaselineCache = false;
  cell.recordsPath = recordsPath;
  cell.rawReportPath = outcome.rawReportPath;
  cell.runCount = outcome.records.length;
  cell.passedCount = outcome.records.filter((rec) => rec.passed).length;
  cell.finishedAt = new Date().toISOString();
  cell.error = outcome.error ?? null;
  cell.status = outcome.error && outcome.records.length === 0 ? 'failed' : 'completed';

  checkpoint.spentUsd = roundUsd(checkpoint.spentUsd + actualCellUsd);
  checkpoint.updatedAt = cell.finishedAt;
  writeJsonAtomic(checkpointPath, checkpoint);
}

function haltCheckpointBudget(checkpoint: ParetoCheckpoint, checkpointPath: string, fromIndex: number, reason: string): void {
  checkpoint.haltedByBudget = true;
  checkpoint.haltReason = reason;
  markRemainingSkippedBudget(checkpoint.cells, fromIndex, reason);
  checkpoint.updatedAt = new Date().toISOString();
  writeJsonAtomic(checkpointPath, checkpoint);
}

function shouldHaltAfterCellSpend(checkpoint: ParetoCheckpoint, index: number): boolean {
  if (isUncappedBudget(checkpoint.budget.maxUsdTotal)) return false;
  return checkpoint.spentUsd >= checkpoint.budget.maxUsdTotal && index + 1 < checkpoint.cells.length;
}

async function runMatrixCellsLoop(params: {
  checkpoint: ParetoCheckpoint;
  checkpointPath: string;
  descriptor: SuiteDescriptor;
  config: ParetoExperimentConfig;
  benchmarkConfig: BenchmarkConfig;
  baselinesDir: string;
  executor: CellExecutor;
  log: (line: string) => void;
}): Promise<void> {
  const { checkpoint, checkpointPath, descriptor, config, baselinesDir, log } = params;
  for (let i = 0; i < checkpoint.cells.length; i++) {
    const cell = checkpoint.cells[i];
    if (cell.status === 'completed') continue;

    const cached = tryLoadBaselineCache({ baselinesDir, cell, descriptor, config });
    if (cached) {
      recordCachedBaselineCell({ cell, checkpoint, checkpointPath, config, cachePath: cached.cachePath, records: cached.records, log });
      continue;
    }

    const decision = checkCellBudget(checkpoint, cell);
    if (!decision.allowed) {
      cell.status = 'skipped_budget';
      cell.error = decision.reason ?? 'Budget guard triggered';
      if (decision.haltMatrix) {
        haltCheckpointBudget(checkpoint, checkpointPath, i + 1, cell.error);
        log(`[pareto] Budget guard halted matrix: ${cell.error}`);
        return;
      }
      checkpoint.updatedAt = new Date().toISOString();
      writeJsonAtomic(checkpointPath, checkpoint);
      continue;
    }

    await executeAndRecordCell({ ...params, cell });
    if (shouldHaltAfterCellSpend(checkpoint, i)) {
      const reason = `Cumulative spend ($${checkpoint.spentUsd.toFixed(4)}) reached maxUsdTotal ($${checkpoint.budget.maxUsdTotal.toFixed(4)})`;
      haltCheckpointBudget(checkpoint, checkpointPath, i + 1, reason);
      log(`[pareto] Budget guard halted matrix after cell: ${reason}`);
      return;
    }
  }
}

export async function runParetoMatrix(config: ParetoExperimentConfig, deps: RunParetoMatrixDependencies = {}): Promise<ParetoRunResult> {
  const log = deps.logger ?? ((line: string) => console.log(line));
  const preflightFn = deps.preflightRunner ?? runPreflight;
  const executor = deps.executor ?? defaultCellExecutor;
  const baselinesDir = path.resolve(deps.baselinesDir ?? DEFAULT_BASELINES_DIR);
  const descriptor = resolveSuiteDescriptor(config.suite);
  const benchmarkConfig = loadBenchmarkConfigFallback(config.configPath);

  const preflight = await preflightFn({
    suite: config.suite,
    tiers: config.tiers,
    modelOverrides: config.modelOverrides,
    harnesses: config.harnesses,
    repeats: config.repeats,
    budget: config.budget,
    maxTasks: config.maxTasks,
    configPath: config.configPath,
    env: deps.env,
    envLocalPath: deps.envLocalPath,
    probeBinaryImpl: deps.probeBinaryImpl,
    skipLiveProbe: config.preflightOnly ? false : config.skipLiveProbe,
  });

  mkdirSync(config.outDir, { recursive: true });
  writeJsonAtomic(path.join(config.outDir, 'preflight.json'), preflight);

  if (config.preflightOnly) {
    log(formatPreflightSummary(preflight));
    return { mode: 'preflight_only', outDir: config.outDir, preflight };
  }

  if (config.dryRun) {
    const dryRunPlanPath = writeDryRunPlan(config, preflight);
    log(formatPreflightSummary(preflight));
    log(`[pareto] Dry-run plan written to ${dryRunPlanPath} (${preflight.costEstimate.cellCount} cells).`);
    return { mode: 'dry_run', outDir: config.outDir, preflight, dryRunPlanPath };
  }

  const checkpointPath = path.join(config.outDir, 'checkpoint.json');
  const checkpoint = loadOrInitCheckpoint(checkpointPath, config, preflight);
  writeJsonAtomic(checkpointPath, checkpoint);

  await runMatrixCellsLoop({ checkpoint, checkpointPath, descriptor, config, benchmarkConfig, baselinesDir, executor, log });

  const { combinedPath, reportPath } = emitOutputs(checkpoint, config.outDir, benchmarkConfig);
  log(`[pareto] Emitted ${combinedPath} and ${reportPath}`);
  return { mode: 'executed', outDir: config.outDir, preflight, checkpoint, combinedPath, reportPath, checkpointPath };
}

if (import.meta.main) {
  const config = parseParetoCliArgs(process.argv.slice(2));
  void runParetoMatrix(config).catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
