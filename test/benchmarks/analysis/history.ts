import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { renderDashboardHtml } from './dashboard';
import { formatOptionalPct, formatOptionalUsd, pct, round, signedPp, usd } from './math';
import { markParetoOptimalPoints, renderParetoMarkdownSection } from './pareto';
import type {
  AnalysisOptions,
  AnalysisSummary,
  BenchmarkConfig,
  HarnessMetricsSummary,
  HistoryHarnessDelta,
  HistoryRunRow,
  HistoryRunSnapshot,
  HistorySummary,
  ModelHarnessMetricsSummary,
  NormalizedRunRecord,
  ParetoFrontierSummary,
} from './types';

export interface HistoryAnalysisDeps {
  loadRunRecordsFromPaths: (inputPaths: readonly string[]) => NormalizedRunRecord[];
  analyzeRuns: (records: readonly NormalizedRunRecord[], config: BenchmarkConfig, options?: AnalysisOptions) => AnalysisSummary;
  computePareto: (records: readonly NormalizedRunRecord[], config: BenchmarkConfig, options?: AnalysisOptions) => ParetoFrontierSummary;
}

const IGNORED_SUBDIR_NAMES = new Set(['logs', 'analysis', 'node_modules', '.git']);

function naturalCompare(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

function safeReadJson(filePath: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function isPrecomputedAnalysisSummary(obj: Record<string, unknown> | null): obj is Record<string, unknown> & AnalysisSummary {
  return Boolean(obj && obj.schemaVersion === 1 && Array.isArray(obj.controlledSameModel) && Array.isArray(obj.endToEndProduct));
}

function resolveTimestamp(sourceFile: string, jsonObj: Record<string, unknown> | null): string {
  const generatedAt = typeof jsonObj?.generatedAt === 'string' ? jsonObj.generatedAt : '';
  if (generatedAt && Number.isFinite(Date.parse(generatedAt))) return generatedAt;
  return statSync(sourceFile).mtime.toISOString();
}

function isHistoryOutputDir(dirPath: string): boolean {
  return existsSync(path.join(dirPath, 'leaderboard-history.md')) || existsSync(path.join(dirPath, 'history-summary.json'));
}

function isCandidateHistorySubdir(root: string, name: string, excludedAbs: string | null): string | null {
  if (name.startsWith('.') || IGNORED_SUBDIR_NAMES.has(name)) return null;
  const abs = path.join(root, name);
  if (excludedAbs === abs || isHistoryOutputDir(abs)) return null;
  return abs;
}

export function discoverHistoryRunDirs(reportsDir: string, excludeDir?: string): string[] {
  const root = path.resolve(reportsDir);
  if (!existsSync(root) || !statSync(root).isDirectory()) return [];
  const excludedAbs = excludeDir ? path.resolve(excludeDir) : null;
  const dirs: string[] = [];

  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const candidate = isCandidateHistorySubdir(root, entry.name, excludedAbs);
    if (candidate) dirs.push(candidate);
  }
  return dirs.sort((a, b) => naturalCompare(path.basename(a), path.basename(b)));
}

interface SnapshotSourceSelection {
  kind: 'raw_files' | 'precomputed_summary';
  files: string[];
  primaryFile: string;
}

function pickCombinedFile(runDir: string, rootJsonFiles: readonly string[]): string | null {
  const combined = rootJsonFiles.filter((name) => /^combined.*\.json$/i.test(name));
  if (combined.length === 0) return null;
  let best = path.join(runDir, combined[0]);
  let bestCount = -1;
  for (const fileName of combined) {
    const abs = path.join(runDir, fileName);
    const json = safeReadJson(abs);
    const count = Array.isArray(json?.runs) ? json.runs.length : 0;
    if (count > bestCount || (count === bestCount && naturalCompare(abs, best) > 0)) {
      best = abs;
      bestCount = count;
    }
  }
  return best;
}

const STANDARD_RESULT_FILES = ['pilot-results.json', 'results.json', 'runs.json', 'results.jsonl', 'runs.jsonl'] as const;

function selectSnapshotSource(runDir: string): SnapshotSourceSelection | null {
  const entries = readdirSync(runDir, { withFileTypes: true }).filter((entry) => entry.isFile());
  const rootJsonFiles = entries.map((entry) => entry.name).filter((name) => name.endsWith('.json'));

  const combined = pickCombinedFile(runDir, rootJsonFiles);
  if (combined) return { kind: 'raw_files', files: [combined], primaryFile: combined };

  for (const candidate of STANDARD_RESULT_FILES) {
    const abs = path.join(runDir, candidate);
    if (existsSync(abs)) return { kind: 'raw_files', files: [abs], primaryFile: abs };
  }

  for (const rel of ['analysis/summary.json', 'summary.json']) {
    const abs = path.join(runDir, rel);
    if (existsSync(abs) && isPrecomputedAnalysisSummary(safeReadJson(abs))) {
      return { kind: 'precomputed_summary', files: [abs], primaryFile: abs };
    }
  }

  const fallbackFiles = entries
    .map((entry) => entry.name)
    .filter((name) => (name.endsWith('.json') || name.endsWith('.jsonl') || name.endsWith('.ndjson')) && name !== 'summary.json')
    .sort(naturalCompare)
    .map((name) => path.join(runDir, name));

  if (fallbackFiles.length > 0) {
    return { kind: 'raw_files', files: fallbackFiles, primaryFile: fallbackFiles[0] };
  }
  return null;
}

const DEFAULT_DIAGNOSTICS_PATCH = {
  reworkCyclesEvaluated: 0,
  reworkConvertedCount: 0,
  reworkEfficacyRate: null,
  crossTaskEligibleArtifacts: 0,
  crossTaskReusedArtifacts: 0,
  crossTaskReuseRate: null,
  disposableArtifacts: [] as string[],
};

function patchHarnessSummaryRow(row: HarnessMetricsSummary): HarnessMetricsSummary {
  return {
    ...row,
    taskLocalPassRate: row.taskLocalPassRate ?? null,
    crossTaskReuseRate: row.crossTaskReuseRate ?? null,
    diagnostics: { ...DEFAULT_DIAGNOSTICS_PATCH, ...row.diagnostics },
  };
}

function patchParetoComparisonRow(comp: ParetoFrontierSummary['comparisons'][number]): ParetoFrontierSummary['comparisons'][number] {
  const derivedParity =
    comp.frontierParity !== undefined
      ? comp.frontierParity
      : comp.frontierPassAt1 !== null && comp.frontierPassAt1 > 0
        ? round(comp.lilkaPassAt1 / comp.frontierPassAt1, 6)
        : null;
  return { ...comp, frontierParity: derivedParity };
}

function normalizePrecomputedSummary(raw: AnalysisSummary): AnalysisSummary {
  const pareto = raw.pareto ?? { points: [], paretoFrontierByMeanCost: [], paretoFrontierByUsdPerPass: [], comparisons: [] };
  return {
    ...raw,
    controlledSameModel: raw.controlledSameModel.map(patchHarnessSummaryRow),
    endToEndProduct: raw.endToEndProduct.map(patchHarnessSummaryRow),
    selfAuthoringRoi: {
      ...raw.selfAuthoringRoi,
      referenceKind: raw.selfAuthoringRoi?.referenceKind ?? 'none',
      reworkEfficacyRate: raw.selfAuthoringRoi?.reworkEfficacyRate ?? null,
    },
    pareto: {
      ...pareto,
      comparisons: (pareto.comparisons ?? []).map(patchParetoComparisonRow),
    },
  };
}

function buildRowsFromSnapshot(runId: string, timestamp: string, summary: AnalysisSummary): HistoryRunRow[] {
  const allHarnesses = [...summary.controlledSameModel, ...summary.endToEndProduct];
  return allHarnesses.map((row) => {
    const models = [...new Set(summary.pareto.points.filter((point) => point.harness === row.harness).map((point) => point.model))];
    return {
      runId,
      timestamp,
      harness: row.harness,
      models,
      runs: row.runs,
      passAt1: row.passAt1,
      taskLocalPassRate: row.taskLocalPassRate,
      invariantViolationRate: row.invariantViolationRate,
      toolErrorRate: row.diagnostics.toolErrorRate,
      retriesTotal: row.diagnostics.retriesTotal,
      reworkLoopsTotal: row.diagnostics.reworkLoopsTotal,
      reworkEfficacyRate: row.diagnostics.reworkEfficacyRate,
      crossTaskReuseRate: row.crossTaskReuseRate,
      meanCostUsd: row.meanCostUsd,
      usdPerPass: row.diagnostics.usdPerPass,
      medianDurationMs: row.medianDurationMs,
    };
  });
}

function loadSnapshotFromDir(
  runDir: string,
  config: BenchmarkConfig,
  deps: HistoryAnalysisDeps,
  options?: AnalysisOptions,
): { snapshot: HistoryRunSnapshot; records: NormalizedRunRecord[] } | null {
  const selected = selectSnapshotSource(runDir);
  if (!selected) return null;

  const runId = path.basename(runDir);
  const primaryJson = safeReadJson(selected.primaryFile);
  const timestamp = resolveTimestamp(selected.primaryFile, primaryJson);

  let summary: AnalysisSummary;
  let records: NormalizedRunRecord[] = [];

  if (selected.kind === 'raw_files') {
    records = deps.loadRunRecordsFromPaths(selected.files);
    if (records.length === 0) return null;
    summary = deps.analyzeRuns(records, config, options);
  } else {
    if (!isPrecomputedAnalysisSummary(primaryJson)) return null;
    summary = normalizePrecomputedSummary(primaryJson);
  }

  const rows = buildRowsFromSnapshot(runId, timestamp, summary);
  const models = [...new Set(summary.pareto.points.map((point) => point.model))];

  return {
    records,
    snapshot: {
      runId,
      runDir,
      sourceFile: path.relative(runDir, selected.primaryFile),
      timestamp,
      totalRuns: summary.totalRuns,
      harnesses: rows.map((row) => row.harness),
      models,
      summary,
      rows,
    },
  };
}

function computeHarnessDeltas(rows: readonly HistoryRunRow[]): HistoryHarnessDelta[] {
  const byHarness = new Map<string, HistoryRunRow[]>();
  for (const row of rows) {
    const bucket = byHarness.get(row.harness) ?? [];
    bucket.push(row);
    byHarness.set(row.harness, bucket);
  }

  const deltas: HistoryHarnessDelta[] = [];
  for (const [harness, series] of [...byHarness.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (series.length < 2) continue;
    const first = series[0];
    const latest = series[series.length - 1];
    const deltaLocal =
      first.taskLocalPassRate !== null && latest.taskLocalPassRate !== null ? round(latest.taskLocalPassRate - first.taskLocalPassRate, 6) : null;

    deltas.push({
      harness,
      firstRunId: first.runId,
      latestRunId: latest.runId,
      appearances: series.length,
      firstPassAt1: first.passAt1,
      latestPassAt1: latest.passAt1,
      deltaPassAt1: round(latest.passAt1 - first.passAt1, 6),
      firstTaskLocalPassRate: first.taskLocalPassRate,
      latestTaskLocalPassRate: latest.taskLocalPassRate,
      deltaTaskLocalPassRate: deltaLocal,
      firstInvariantViolationRate: first.invariantViolationRate,
      latestInvariantViolationRate: latest.invariantViolationRate,
      deltaInvariantViolationRate: round(latest.invariantViolationRate - first.invariantViolationRate, 6),
      firstToolErrorRate: first.toolErrorRate,
      latestToolErrorRate: latest.toolErrorRate,
      deltaToolErrorRate: round(latest.toolErrorRate - first.toolErrorRate, 6),
      firstRetriesTotal: first.retriesTotal,
      latestRetriesTotal: latest.retriesTotal,
      deltaRetriesTotal: latest.retriesTotal - first.retriesTotal,
      firstMeanCostUsd: first.meanCostUsd,
      latestMeanCostUsd: latest.meanCostUsd,
      deltaMeanCostUsd: round(latest.meanCostUsd - first.meanCostUsd, 6),
      firstMedianDurationMs: first.medianDurationMs,
      latestMedianDurationMs: latest.medianDurationMs,
      deltaMedianDurationMs: round(latest.medianDurationMs - first.medianDurationMs, 2),
    });
  }

  return deltas;
}

function mergeRecordsByPair(target: Map<string, NormalizedRunRecord[]>, records: readonly NormalizedRunRecord[]): void {
  const grouped = new Map<string, NormalizedRunRecord[]>();
  for (const rec of records) {
    const key = `${rec.model || 'unknown'}||${rec.harness}`;
    const bucket = grouped.get(key) ?? [];
    bucket.push(rec);
    grouped.set(key, bucket);
  }
  for (const [key, group] of grouped.entries()) {
    target.set(key, group);
  }
}

function mergePointsByPair(target: Map<string, ModelHarnessMetricsSummary>, points: readonly ModelHarnessMetricsSummary[]): void {
  for (const point of points) {
    target.set(`${point.model}||${point.harness}`, { ...point });
  }
}

function buildAggregatedPareto(
  loaded: ReadonlyArray<{ snapshot: HistoryRunSnapshot; records: NormalizedRunRecord[] }>,
  config: BenchmarkConfig,
  deps: HistoryAnalysisDeps,
  options?: AnalysisOptions,
): ParetoFrontierSummary {
  const latestRecordsByPair = new Map<string, NormalizedRunRecord[]>();
  const latestPointsByPair = new Map<string, ModelHarnessMetricsSummary>();

  for (const item of loaded) {
    if (item.records.length > 0) mergeRecordsByPair(latestRecordsByPair, item.records);
    else mergePointsByPair(latestPointsByPair, item.snapshot.summary.pareto.points);
  }

  if (latestRecordsByPair.size > 0) {
    return deps.computePareto([...latestRecordsByPair.values()].flat(), config, options);
  }

  const points = [...latestPointsByPair.values()];
  const { paretoFrontierByMeanCost, paretoFrontierByUsdPerPass } = markParetoOptimalPoints(points);
  return { points, paretoFrontierByMeanCost, paretoFrontierByUsdPerPass, comparisons: [] };
}

export function analyzeHistory(
  reportsDir: string,
  config: BenchmarkConfig,
  deps: HistoryAnalysisDeps,
  options?: AnalysisOptions & { excludeDir?: string },
): HistorySummary {
  const dirs = discoverHistoryRunDirs(reportsDir, options?.excludeDir);
  const loaded: Array<{ snapshot: HistoryRunSnapshot; records: NormalizedRunRecord[] }> = [];

  for (const dir of dirs) {
    const item = loadSnapshotFromDir(dir, config, deps, options);
    if (item) loaded.push(item);
  }

  loaded.sort((a, b) => Date.parse(a.snapshot.timestamp) - Date.parse(b.snapshot.timestamp) || naturalCompare(a.snapshot.runId, b.snapshot.runId));

  const snapshots = loaded.map((item) => item.snapshot);
  const rows = snapshots.flatMap((snap) => snap.rows);
  const harnessDeltas = computeHarnessDeltas(rows);
  const latestSummary = snapshots.length > 0 ? snapshots[snapshots.length - 1].summary : null;
  const aggregatedPareto = buildAggregatedPareto(loaded, config, deps, options);

  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    reportsDir: path.resolve(reportsDir),
    snapshots,
    rows,
    harnessDeltas,
    latestSummary,
    aggregatedPareto,
  };
}

function shortDate(iso: string): string {
  return iso.length >= 16 ? iso.slice(0, 16).replace('T', ' ') : iso;
}

function renderSnapshotOverviewTable(snapshots: readonly HistoryRunSnapshot[]): string[] {
  if (snapshots.length === 0) return ['_No historical benchmark runs discovered._'];
  const lines = [
    '| Run ID | Timestamp (UTC) | Source | Total Runs | Harnesses | Best pass@1 | Best Task-Local |',
    '| --- | --- | --- | ---: | ---: | ---: | ---: |',
  ];
  for (const snap of snapshots) {
    const bestPass = snap.rows.length > 0 ? Math.max(...snap.rows.map((row) => row.passAt1)) : 0;
    const localVals = snap.rows.map((row) => row.taskLocalPassRate).filter((v): v is number => v !== null);
    const bestLocal = localVals.length > 0 ? Math.max(...localVals) : null;
    lines.push(
      `| ${snap.runId} | ${shortDate(snap.timestamp)} | \`${snap.sourceFile}\` | ${snap.totalRuns} | ${snap.harnesses.length} | ${pct(bestPass)} | ${formatOptionalPct(bestLocal)} |`,
    );
  }
  return lines;
}

function renderEvolutionRowsTable(rows: readonly HistoryRunRow[]): string[] {
  if (rows.length === 0) return ['_No harness evaluation rows recorded._'];
  const lines = [
    '| Run ID | Harness | pass@1 | Task-Local | Invariant Viol. | Tool Error % | Retries | Rework Loops | Rework Eff. | Cross-Task Reuse | Mean USD | USD / Pass | Median ms |',
    '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
  ];
  for (const row of rows) {
    lines.push(
      `| ${row.runId} | ${row.harness} | ${pct(row.passAt1)} | ${formatOptionalPct(row.taskLocalPassRate)} | ${pct(row.invariantViolationRate)} | ${pct(row.toolErrorRate)} | ${row.retriesTotal} | ${row.reworkLoopsTotal} | ${formatOptionalPct(row.reworkEfficacyRate)} | ${formatOptionalPct(row.crossTaskReuseRate)} | ${usd(row.meanCostUsd)} | ${formatOptionalUsd(row.usdPerPass)} | ${Math.round(row.medianDurationMs)} |`,
    );
  }
  return lines;
}

function signedUsd(delta: number): string {
  const sign = delta >= 0 ? '+' : '-';
  return `${sign}$${Math.abs(delta).toFixed(4)}`;
}

function signedInt(delta: number): string {
  const sign = delta >= 0 ? '+' : '';
  return `${sign}${Math.round(delta)}`;
}

function renderHarnessDeltaTable(deltas: readonly HistoryHarnessDelta[]): string[] {
  if (deltas.length === 0) return ['_At least two historical runs for the same harness are required to compute longitudinal deltas._'];
  const lines = [
    '| Harness | Span | Runs | pass@1 (First → Latest) | Δ pass@1 | Δ Inv. Viol. | Δ Tool Err | Δ Retries | Δ Mean USD | Δ Median ms |',
    '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
  ];
  for (const d of deltas) {
    lines.push(
      `| ${d.harness} | ${d.firstRunId} → ${d.latestRunId} | ${d.appearances} | ${pct(d.firstPassAt1)} → ${pct(d.latestPassAt1)} | ${signedPp(d.deltaPassAt1)} | ${signedPp(d.deltaInvariantViolationRate)} | ${signedPp(d.deltaToolErrorRate)} | ${signedInt(d.deltaRetriesTotal)} | ${signedUsd(d.deltaMeanCostUsd)} | ${signedInt(d.deltaMedianDurationMs)} |`,
    );
  }
  return lines;
}

export function renderHistoryMarkdown(history: HistorySummary): string {
  const lines: string[] = [
    '# Lilka Benchmark Longitudinal Leaderboard History',
    '',
    `- Generated: ${history.generatedAt}`,
    `- Reports Scanned: \`${history.reportsDir}\``,
    `- Snapshots Discovered: ${history.snapshots.length} (${history.rows.length} harness-run rows)`,
    '',
    '## Benchmark Runs Overview',
    '',
    ...renderSnapshotOverviewTable(history.snapshots),
    '',
    '## Longitudinal Harness Deltas (First → Latest)',
    '',
    ...renderHarnessDeltaTable(history.harnessDeltas),
    '',
    '## Per-Run Evolution Matrix',
    '',
    ...renderEvolutionRowsTable(history.rows),
    '',
    '## Latest Multi-Model × Harness Pareto Frontier',
    '',
    ...renderParetoMarkdownSection(history.aggregatedPareto),
  ];
  return `${lines.join('\n').trimEnd()}\n`;
}

export function writeHistoryArtifacts(
  history: HistorySummary,
  outDir: string,
): { leaderboardMdPath: string; dashboardHtmlPath: string; historyJsonPath: string } {
  const resolvedOut = path.resolve(outDir);
  mkdirSync(resolvedOut, { recursive: true });
  const leaderboardMdPath = path.join(resolvedOut, 'leaderboard-history.md');
  const dashboardHtmlPath = path.join(resolvedOut, 'dashboard.html');
  const historyJsonPath = path.join(resolvedOut, 'history-summary.json');

  writeFileSync(leaderboardMdPath, renderHistoryMarkdown(history), 'utf8');
  writeFileSync(historyJsonPath, `${JSON.stringify(history, null, 2)}\n`, 'utf8');

  const fallbackSummary: AnalysisSummary = history.latestSummary ?? {
    schemaVersion: 1,
    generatedAt: history.generatedAt,
    repeatsK: 1,
    totalRuns: 0,
    budget: {
      maxUsdPerTask: 0,
      maxUsdTotal: 0,
      observedTotalUsd: 0,
      observedMaxRunUsd: 0,
      withinTotalBudget: true,
      withinPerTaskBudget: true,
    },
    controlledSameModel: [],
    endToEndProduct: [],
    selfAuthoringRoi: {
      available: false,
      referenceKind: 'none',
      baseHarness: 'peer',
      metaHarness: 'lilka-meta',
      artifactsCreated: 0,
      artifactsModified: 0,
      artifactsInvoked: 0,
      utilizationPct: 0,
      crossTaskReuseRate: null,
      reworkEfficacyRate: null,
      disposableArtifacts: [],
      basePassAt1: 0,
      metaPassAt1: 0,
      deltaPassAt1: 0,
      basePassPowK: 0,
      metaPassPowK: 0,
      deltaPassPowK: 0,
      baseMeanCostUsd: 0,
      metaMeanCostUsd: 0,
      deltaCostUsd: 0,
      costPerAdditionalPassUsd: null,
    },
    amortizationCurves: [],
    pareto: history.aggregatedPareto,
  };

  writeFileSync(dashboardHtmlPath, renderDashboardHtml({ summary: fallbackSummary, history }), 'utf8');
  return { leaderboardMdPath, dashboardHtmlPath, historyJsonPath };
}
