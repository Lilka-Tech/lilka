import { computeCrossTaskReuse, summarizeReworkEfficacy } from './efficacy';
import { formatOptionalPct, formatOptionalRatio, formatOptionalUsd, groupByKey, mean, median, pct, round, safeRatio, signedPp, usd } from './math';
import type {
  AnalysisOptions,
  BenchmarkConfig,
  ComparisonGroup,
  ModelHarnessMetricsSummary,
  ModelPricing,
  ModelTier,
  NormalizedRunRecord,
  ParetoFrontierSummary,
  ParetoThesisComparison,
} from './types';

const CHEAP_INPUT_CEILING = 0.5;
const WORKHORSE_INPUT_CEILING = 1.5;

const CHEAP_NAME_RE = /(?:flash-lite|lite|mini|nano|small|7b|8b|3b|micro)/i;
const WORKHORSE_NAME_RE = /(?:flash|haiku|deepseek-reasoner|workhorse|medium)/i;
const FRONTIER_NAME_RE = /(?:opus|sonnet|pro|gpt-5|gpt-4\.1|\bo3\b|\bo1\b|frontier)/i;

function normalizeModelName(modelName: string): string {
  return modelName.includes('/') ? modelName.split('/').slice(1).join('/') : modelName;
}

function lookupModelPricing(modelName: string, models: Readonly<Record<string, ModelPricing>>): ModelPricing | undefined {
  const normalized = normalizeModelName(modelName);
  if (models[modelName]) return models[modelName];
  if (models[normalized]) return models[normalized];
  for (const [key, pricing] of Object.entries(models)) {
    if (normalized.startsWith(key)) return pricing;
  }
  return undefined;
}

export function classifyModelTier(
  modelName: string,
  models: Readonly<Record<string, ModelPricing>>,
  tierOverrides?: Readonly<Record<string, ModelTier>>,
): ModelTier {
  const normalized = normalizeModelName(modelName);
  if (tierOverrides?.[modelName]) return tierOverrides[modelName];
  if (tierOverrides?.[normalized]) return tierOverrides[normalized];

  const pricing = lookupModelPricing(modelName, models);
  if (pricing?.tier) return pricing.tier;

  if (pricing && pricing.inputPer1m > 0) {
    if (pricing.inputPer1m < CHEAP_INPUT_CEILING) return 'cheap';
    if (pricing.inputPer1m < WORKHORSE_INPUT_CEILING) return 'workhorse';
    return 'frontier';
  }

  if (CHEAP_NAME_RE.test(normalized)) return 'cheap';
  if (WORKHORSE_NAME_RE.test(normalized)) return 'workhorse';
  if (FRONTIER_NAME_RE.test(normalized)) return 'frontier';
  return 'unknown';
}

function isDominated(candidate: { score: number; cost: number }, others: ReadonlyArray<{ score: number; cost: number }>): boolean {
  return others.some(
    (other) => other.cost <= candidate.cost && other.score >= candidate.score && (other.cost < candidate.cost || other.score > candidate.score),
  );
}

export function markParetoOptimalPoints(points: ModelHarnessMetricsSummary[]): {
  paretoFrontierByMeanCost: ModelHarnessMetricsSummary[];
  paretoFrontierByUsdPerPass: ModelHarnessMetricsSummary[];
} {
  const meanCostPairs = points.map((point) => ({ score: point.passAt1, cost: point.meanCostUsd }));
  for (let i = 0; i < points.length; i++) {
    points[i].paretoOptimalByMeanCost = !isDominated(meanCostPairs[i], meanCostPairs);
  }

  const passPriced = points.filter((point) => point.usdPerPass !== null);
  const passCostPairs = passPriced.map((point) => ({ score: point.passAt1, cost: point.usdPerPass as number }));
  for (let i = 0; i < passPriced.length; i++) {
    passPriced[i].paretoOptimalByUsdPerPass = !isDominated(passCostPairs[i], passCostPairs);
  }

  const paretoFrontierByMeanCost = points
    .filter((point) => point.paretoOptimalByMeanCost)
    .sort((a, b) => a.meanCostUsd - b.meanCostUsd || b.passAt1 - a.passAt1);

  const paretoFrontierByUsdPerPass = points
    .filter((point) => point.paretoOptimalByUsdPerPass)
    .sort((a, b) => (a.usdPerPass ?? Infinity) - (b.usdPerPass ?? Infinity) || b.passAt1 - a.passAt1);

  return { paretoFrontierByMeanCost, paretoFrontierByUsdPerPass };
}

export interface ParetoComputeDeps {
  resolveRunCostUsd: (record: NormalizedRunRecord, config: BenchmarkConfig) => number;
  computePassAt1: (taskOutcomes: ReadonlyMap<string, readonly boolean[]>) => number;
  computePassPowK: (taskOutcomes: ReadonlyMap<string, readonly boolean[]>, k: number) => number;
  resolveComparisonGroup: (harness: string, config: BenchmarkConfig) => ComparisonGroup;
}

function buildTaskOutcomeMap(records: readonly NormalizedRunRecord[], pick: (rec: NormalizedRunRecord) => boolean | undefined): Map<string, boolean[]> {
  const map = new Map<string, boolean[]>();
  for (const rec of records) {
    const outcome = pick(rec);
    if (outcome === undefined) continue;
    const key = rec.dataset ? `${rec.dataset}:${rec.taskId}` : rec.taskId;
    const bucket = map.get(key) ?? [];
    bucket.push(outcome);
    map.set(key, bucket);
  }
  return map;
}

const PREFERRED_PEER_ORDER = ['claude-code', 'goose', 'opencode', 'codex', 'gemini-cli', 'aider', 'dsh'] as const;

function peerPreferenceRank(harness: string): number {
  const index = PREFERRED_PEER_ORDER.indexOf(harness as (typeof PREFERRED_PEER_ORDER)[number]);
  return index >= 0 ? index : PREFERRED_PEER_ORDER.length;
}

function isCanonicalLilkaHarness(harness: string, config: BenchmarkConfig): boolean {
  if (harness === 'lilka-meta') return true;
  if (config.harnesses[harness]?.selfAuthoring) return true;
  return harness.startsWith('lilka-meta') || harness === 'lilka-line';
}

function isControlledPeerHarness(point: ModelHarnessMetricsSummary): boolean {
  return !point.harness.startsWith('lilka-') && point.comparisonGroup === 'controlled_same_model';
}

function pickBestPeer(candidates: readonly ModelHarnessMetricsSummary[]): ModelHarnessMetricsSummary | undefined {
  return [...candidates].sort(
    (a, b) => b.passAt1 - a.passAt1 || peerPreferenceRank(a.harness) - peerPreferenceRank(b.harness) || a.meanCostUsd - b.meanCostUsd,
  )[0];
}

function summarizeModelHarnessPoint(
  model: string,
  harness: string,
  records: readonly NormalizedRunRecord[],
  config: BenchmarkConfig,
  repeatsK: number,
  deps: ParetoComputeDeps,
  tierOverrides?: Readonly<Record<string, ModelTier>>,
): ModelHarnessMetricsSummary {
  const taskOutcomes = buildTaskOutcomeMap(records, (rec) => rec.passed);
  const localOutcomes = buildTaskOutcomeMap(records, (rec) => rec.taskLocalPassed);
  const costs = records.map((rec) => deps.resolveRunCostUsd(rec, config));
  const totalCostUsd = round(
    costs.reduce((acc, item) => acc + item, 0),
    6,
  );
  const passedRuns = records.filter((rec) => rec.passed).length;
  const toolCalls = records.reduce((acc, rec) => acc + rec.toolCallCount, 0);
  const toolErrors = records.reduce((acc, rec) => acc + rec.toolErrorCount, 0);
  const invariantsTotal = records.reduce((acc, rec) => acc + rec.invariantsTotal, 0);
  const invariantsFailed = records.reduce((acc, rec) => acc + rec.invariantsFailed, 0);
  const rework = summarizeReworkEfficacy(records);
  const reuse = computeCrossTaskReuse(records);

  return {
    model,
    modelTier: classifyModelTier(model, config.models, tierOverrides),
    harness,
    comparisonGroup: deps.resolveComparisonGroup(harness, config),
    isLilka: harness.startsWith('lilka-'),
    runs: records.length,
    tasksEvaluated: taskOutcomes.size,
    passAt1: deps.computePassAt1(taskOutcomes),
    passPowK: deps.computePassPowK(taskOutcomes, repeatsK),
    taskLocalPassRate: localOutcomes.size > 0 ? deps.computePassAt1(localOutcomes) : null,
    invariantViolationRate: safeRatio(invariantsFailed, invariantsTotal),
    meanCostUsd: round(mean(costs), 6),
    totalCostUsd,
    usdPerPass: passedRuns > 0 ? round(totalCostUsd / passedRuns, 6) : null,
    medianDurationMs: round(median(records.map((rec) => rec.durationMs)), 2),
    toolErrorRate: safeRatio(toolErrors, toolCalls),
    reworkEfficacyRate: rework.reworkEfficacyRate,
    crossTaskReuseRate: reuse.crossTaskReuseRate,
    paretoOptimalByMeanCost: false,
    paretoOptimalByUsdPerPass: false,
  };
}

function findPeerReferencePoint(
  lilkaPoint: ModelHarnessMetricsSummary,
  sameModelPoints: readonly ModelHarnessMetricsSummary[],
): { point: ModelHarnessMetricsSummary; kind: 'peer' | 'legacy_base' } | undefined {
  const controlledPeers = sameModelPoints.filter(isControlledPeerHarness);
  const bestPeer = pickBestPeer(controlledPeers);
  if (bestPeer) return { point: bestPeer, kind: 'peer' };

  const legacyBases = sameModelPoints.filter((point) => point.harness !== lilkaPoint.harness && point.harness.startsWith('lilka-base'));
  const legacyBest = pickBestPeer(legacyBases);
  if (legacyBest) return { point: legacyBest, kind: 'legacy_base' };

  return undefined;
}

const TIER_RANK: Record<ModelTier, number> = {
  unknown: 0,
  cheap: 1,
  workhorse: 2,
  frontier: 3,
};

function findFrontierAnchor(
  smallTier: ModelTier,
  allPoints: readonly ModelHarnessMetricsSummary[],
  config: BenchmarkConfig,
): ModelHarnessMetricsSummary | undefined {
  const frontierPeers = allPoints.filter((point) => point.modelTier === 'frontier' && isControlledPeerHarness(point));
  if (frontierPeers.length > 0) return pickBestPeer(frontierPeers);

  const frontierFallback = allPoints.filter((point) => point.modelTier === 'frontier' && !isCanonicalLilkaHarness(point.harness, config));
  if (frontierFallback.length > 0) return pickBestPeer(frontierFallback);

  const higherPeers = allPoints.filter((point) => TIER_RANK[point.modelTier] > TIER_RANK[smallTier] && isControlledPeerHarness(point));
  if (higherPeers.length > 0) return pickBestPeer(higherPeers);

  const higherFallback = allPoints.filter((point) => TIER_RANK[point.modelTier] > TIER_RANK[smallTier] && !isCanonicalLilkaHarness(point.harness, config));
  return pickBestPeer(higherFallback);
}

function computeGapClosure(lilkaPassAt1: number, peerPassAt1: number, frontierPassAt1: number): number | null {
  const gap = frontierPassAt1 - peerPassAt1;
  return gap > 0 ? round((lilkaPassAt1 - peerPassAt1) / gap, 6) : null;
}

function computeFrontierParity(lilkaPassAt1: number, frontierPassAt1: number): number | null {
  return frontierPassAt1 > 0 ? round(lilkaPassAt1 / frontierPassAt1, 6) : null;
}

function computePositiveRatio(numerator: number | null, denominator: number | null): number | null {
  if (numerator === null || denominator === null || numerator <= 0 || denominator <= 0) return null;
  return round(numerator / denominator, 4);
}

function extractFrontierFields(frontierAnchor: ModelHarnessMetricsSummary | undefined) {
  if (!frontierAnchor) {
    return {
      frontierModel: null,
      frontierModelTier: null,
      frontierHarness: null,
      frontierPassAt1: null,
      frontierMeanCostUsd: null,
      frontierUsdPerPass: null,
    };
  }
  return {
    frontierModel: frontierAnchor.model,
    frontierModelTier: frontierAnchor.modelTier,
    frontierHarness: frontierAnchor.harness,
    frontierPassAt1: frontierAnchor.passAt1,
    frontierMeanCostUsd: frontierAnchor.meanCostUsd,
    frontierUsdPerPass: frontierAnchor.usdPerPass,
  };
}

function buildThesisComparison(
  lilkaPoint: ModelHarnessMetricsSummary,
  peerRef: { point: ModelHarnessMetricsSummary; kind: 'peer' | 'legacy_base' },
  frontierAnchor: ModelHarnessMetricsSummary | undefined,
): ParetoThesisComparison {
  const basePoint = peerRef.point;
  const harnessUpliftDelta = round(lilkaPoint.passAt1 - basePoint.passAt1, 6);
  const frontierFields = extractFrontierFields(frontierAnchor);
  const frontierGapClosure = frontierAnchor ? computeGapClosure(lilkaPoint.passAt1, basePoint.passAt1, frontierAnchor.passAt1) : null;
  const frontierParity = frontierAnchor ? computeFrontierParity(lilkaPoint.passAt1, frontierAnchor.passAt1) : null;
  const costEfficiencyRatio = frontierAnchor ? computePositiveRatio(frontierAnchor.usdPerPass, lilkaPoint.usdPerPass) : null;
  const meanCostSavingsRatio = frontierAnchor ? computePositiveRatio(frontierAnchor.meanCostUsd, lilkaPoint.meanCostUsd) : null;

  return {
    smallModel: lilkaPoint.model,
    smallModelTier: lilkaPoint.modelTier,
    lilkaHarness: lilkaPoint.harness,
    lilkaPassAt1: lilkaPoint.passAt1,
    lilkaMeanCostUsd: lilkaPoint.meanCostUsd,
    lilkaUsdPerPass: lilkaPoint.usdPerPass,
    peerReferenceKind: peerRef.kind,
    baseHarness: basePoint.harness,
    basePassAt1: basePoint.passAt1,
    baseMeanCostUsd: basePoint.meanCostUsd,
    baseUsdPerPass: basePoint.usdPerPass,
    harnessUpliftDelta,
    ...frontierFields,
    frontierGapClosure,
    frontierParity,
    costEfficiencyRatio,
    meanCostSavingsRatio,
  };
}

function selectCanonicalLilkaPoints(sameModelPoints: readonly ModelHarnessMetricsSummary[], config: BenchmarkConfig): ModelHarnessMetricsSummary[] {
  const canonical = sameModelPoints.find((point) => point.harness === 'lilka-meta');
  if (canonical) return [canonical];
  return sameModelPoints.filter((point) => isCanonicalLilkaHarness(point.harness, config));
}

function computeThesisComparisons(points: readonly ModelHarnessMetricsSummary[], config: BenchmarkConfig): ParetoThesisComparison[] {
  const byModel = groupByKey(points, (point) => point.model);
  const comparisons: ParetoThesisComparison[] = [];

  for (const sameModelPoints of byModel.values()) {
    const lilkaTargets = selectCanonicalLilkaPoints(sameModelPoints, config);
    for (const lilkaPoint of lilkaTargets) {
      const peerRef = findPeerReferencePoint(lilkaPoint, sameModelPoints);
      if (!peerRef) continue;
      const frontierAnchor = lilkaPoint.modelTier === 'frontier' ? undefined : findFrontierAnchor(lilkaPoint.modelTier, points, config);
      comparisons.push(buildThesisComparison(lilkaPoint, peerRef, frontierAnchor));
    }
  }

  return comparisons.sort(
    (a, b) =>
      TIER_RANK[a.smallModelTier] - TIER_RANK[b.smallModelTier] || a.smallModel.localeCompare(b.smallModel) || a.lilkaHarness.localeCompare(b.lilkaHarness),
  );
}

export function computeParetoSummary(
  records: readonly NormalizedRunRecord[],
  config: BenchmarkConfig,
  deps: ParetoComputeDeps,
  options?: AnalysisOptions,
): ParetoFrontierSummary {
  const repeatsK = Math.max(1, Math.trunc(options?.repeatsK ?? config.budget.repeatsK));
  const byPair = groupByKey(records, (rec) => `${rec.model || 'unknown'}||${rec.harness}`);
  const points: ModelHarnessMetricsSummary[] = [];

  for (const [key, group] of [...byPair.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const separator = key.indexOf('||');
    const model = key.slice(0, separator);
    const harness = key.slice(separator + 2);
    points.push(summarizeModelHarnessPoint(model, harness, group, config, repeatsK, deps, options?.tierOverrides));
  }

  const { paretoFrontierByMeanCost, paretoFrontierByUsdPerPass } = markParetoOptimalPoints(points);
  const comparisons = computeThesisComparisons(points, config);

  return {
    points,
    paretoFrontierByMeanCost,
    paretoFrontierByUsdPerPass,
    comparisons,
  };
}

function paretoBadge(point: ModelHarnessMetricsSummary): string {
  if (point.paretoOptimalByMeanCost && point.paretoOptimalByUsdPerPass) return 'Mean + $/Pass';
  if (point.paretoOptimalByMeanCost) return 'Mean USD';
  if (point.paretoOptimalByUsdPerPass) return 'USD / Pass';
  return '-';
}

function shortModelLabel(model: string): string {
  return model.replace(/-preview$/i, '').replace(/^gemini-/, 'gem-');
}

function buildMermaidParetoChart(points: readonly ModelHarnessMetricsSummary[]): string[] {
  if (points.length < 2) return [];
  const ordered = [...points].sort((a, b) => a.meanCostUsd - b.meanCostUsd || b.passAt1 - a.passAt1);
  const distinctModels = new Set(ordered.map((point) => point.model)).size;
  const labels = ordered.map((point) => {
    const core = distinctModels > 1 ? `${shortModelLabel(point.model)}/${point.harness}` : point.harness;
    return `"${core} $${point.meanCostUsd.toFixed(3)}"`;
  });
  const scores = ordered.map((point) => Number((point.passAt1 * 100).toFixed(1)));

  let runningMax = 0;
  const frontierEnvelope = ordered.map((point) => {
    runningMax = Math.max(runningMax, Number((point.passAt1 * 100).toFixed(1)));
    return runningMax;
  });

  return [
    '```mermaid',
    'xychart-beta',
    '    title "Model x Harness pass@1 (%) Ordered by Mean USD/Task"',
    `    x-axis [${labels.join(', ')}]`,
    '    y-axis "pass@1 (%)" 0 --> 100',
    `    bar [${scores.join(', ')}]`,
    `    line [${frontierEnvelope.join(', ')}]`,
    '```',
  ];
}

export function renderParetoMarkdownSection(pareto: ParetoFrontierSummary): string[] {
  if (pareto.points.length === 0) return ['_No `(model, harness)` points recorded._'];

  const showLocal = pareto.points.some((point) => point.taskLocalPassRate !== null);
  const headers = ['Model', 'Tier', 'Harness', 'Runs', 'pass@1'];
  const align = ['---', '---', '---', '---:', '---:'];
  if (showLocal) {
    headers.push('Task-Local');
    align.push('---:');
  }
  headers.push('Mean USD', 'USD / Pass', 'Pareto Optimal');
  align.push('---:', '---:', '---');

  const lines: string[] = [`| ${headers.join(' | ')} |`, `| ${align.join(' | ')} |`];
  for (const point of pareto.points) {
    const cells = [point.model, point.modelTier, point.harness, String(point.runs), pct(point.passAt1)];
    if (showLocal) cells.push(formatOptionalPct(point.taskLocalPassRate));
    cells.push(usd(point.meanCostUsd), formatOptionalUsd(point.usdPerPass), paretoBadge(point));
    lines.push(`| ${cells.join(' | ')} |`);
  }

  if (pareto.comparisons.length > 0) {
    lines.push(
      '',
      '### Pareto Thesis Uplift, Frontier Gap Closure & Parity',
      '',
      '| Small Model (Tier) | Lilka Harness | Peer Ref | Harness Uplift Δ | Frontier Anchor | Frontier Gap Closure | Frontier Parity % | Cost Efficiency Ratio |',
      '| --- | --- | --- | ---: | --- | ---: | ---: | ---: |',
    );
    for (const item of pareto.comparisons) {
      const anchor = item.frontierModel && item.frontierHarness ? `${item.frontierModel} / ${item.frontierHarness}` : 'N/A';
      lines.push(
        `| ${item.smallModel} (${item.smallModelTier}) | ${item.lilkaHarness} (${pct(item.lilkaPassAt1)}) | ${item.baseHarness} (${pct(item.basePassAt1)}) | ${signedPp(item.harnessUpliftDelta)} | ${anchor} | ${formatOptionalPct(item.frontierGapClosure)} | ${formatOptionalPct(item.frontierParity)} | ${formatOptionalRatio(item.costEfficiencyRatio)} |`,
      );
    }
  }

  const chart = buildMermaidParetoChart(pareto.points);
  if (chart.length > 0) {
    lines.push('', ...chart);
  }

  return lines;
}
