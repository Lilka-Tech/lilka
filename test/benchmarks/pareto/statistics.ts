import { type BenchmarkConfig, computeEffectiveCostUsd, computePassAt1, computePassPowK } from '../analyze';
import { resolveParetoModelPricing } from './preflight';
import { MODEL_TIERS, type ModelTier, type ParetoNormalizedRunRecord } from './types';

export const WILSON_Z_95 = 1.959963984540054;
const EPSILON = 1e-9;

export interface WilsonInterval {
  point: number;
  lower: number;
  upper: number;
  passed: number;
  total: number;
  z: number;
}

export interface CostPassSample {
  passed: boolean;
  costUsd: number;
}

export interface BootstrapCostPerPassResult {
  seed: number;
  iterations: number;
  validIterations: number;
  skippedZeroPassIterations: number;
  baselineUsdPerPass: number | null;
  treatmentUsdPerPass: number | null;
  observedDeltaUsdPerPass: number | null;
  deltaCi95: [number, number] | null;
  observedEfficiencyRatio: number | null;
  efficiencyRatioCi95: [number, number] | null;
}

export interface ParetoPoint {
  id: string;
  tier: ModelTier;
  model: string;
  harness: string;
  passRate: number;
  costPerTaskUsd: number;
  costPerPassUsd: number | null;
}

export interface DominatedParetoPoint {
  point: ParetoPoint;
  dominatedBy: string[];
}

export interface ParetoFrontierResult {
  costMetric: 'costPerTask' | 'costPerPass';
  frontier: ParetoPoint[];
  dominated: DominatedParetoPoint[];
}

export interface FrontierGapClosureResult {
  gapClosurePct: number | null;
  closedGap: number;
  baselineGap: number;
  status: 'exceeded_frontier' | 'closed' | 'unchanged' | 'regressed' | 'no_positive_gap';
}

export interface ParetoCellSummary {
  id: string;
  tier: ModelTier;
  model: string;
  harness: string;
  runs: number;
  tasksEvaluated: number;
  passedRuns: number;
  passRate: number;
  passAt1: number;
  passPowK: number;
  localPassRate: number | null;
  wilson95: WilsonInterval;
  invariantViolationRate: number;
  falsePositiveRate: number;
  totalCostUsd: number;
  meanCostPerTaskUsd: number;
  usdPerPass: number | null;
  cacheHitRate: number;
  medianDurationMs: number;
  retriesTotal: number;
  reworkLoopsTotal: number;
  artifactsCreated: number;
  artifactsInvoked: number;
  crossTaskReuseRate: number | null;
  samples: CostPassSample[];
}

export interface PairedComparisonSummary {
  label: string;
  smallTier: ModelTier;
  smallModel: string;
  smallLilkaHarness: string;
  smallBaseHarness: string;
  frontierTier: ModelTier;
  frontierModel: string;
  frontierBaseHarness: string;
  harnessUpliftDelta: number;
  frontierGapClosure: FrontierGapClosureResult;
  frontierParityPct: number | null;
  costEfficiencyRatio: number | null;
  scoreRatioToFrontier: number | null;
  bootstrapCostPerPass: BootstrapCostPerPassResult;
}

export interface Layer2CompoundingSummary {
  available: boolean;
  metaHarness: string | null;
  stepCount: number;
  earlyMeanCostUsd: number;
  lateMeanCostUsd: number;
  costTrendDeltaUsd: number;
  earlyErrorRate: number;
  lateErrorRate: number;
  errorTrendDelta: number;
  crossTaskReuseRate: number | null;
  baselineEarlyInvariantViolationRate: number | null;
  baselineLateInvariantViolationRate: number | null;
}

export type CriterionStatus = 'passed' | 'partial' | 'failed' | 'insufficient_data';

export interface ThesisCriterionResult {
  name: 'Same-Model Dominance' | 'Pareto Frontier Win' | 'Layer 2 Compounding';
  status: CriterionStatus;
  summary: string;
  evidence: string[];
}

export type OverallThesisVerdict = 'PROVEN' | 'PARTIALLY_PROVEN' | 'NOT_PROVEN' | 'INSUFFICIENT_DATA';

export interface ThesisEvaluation {
  overallVerdict: OverallThesisVerdict;
  criteria: ThesisCriterionResult[];
  cells: ParetoCellSummary[];
  paretoByCostPerTask: ParetoFrontierResult;
  paretoByCostPerPass: ParetoFrontierResult;
  comparisons: PairedComparisonSummary[];
  layer2Compounding: Layer2CompoundingSummary;
}

function round(value: number, digits = 6): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function quantile(sortedValues: readonly number[], q: number): number {
  if (sortedValues.length === 0) return 0;
  if (sortedValues.length === 1) return sortedValues[0];
  const pos = Math.max(0, Math.min(sortedValues.length - 1, q * (sortedValues.length - 1)));
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sortedValues[lo];
  const weight = pos - lo;
  return sortedValues[lo] * (1 - weight) + sortedValues[hi] * weight;
}

export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

export function computeWilsonInterval(passed: number, total: number, z = WILSON_Z_95): WilsonInterval {
  if (total <= 0) {
    return { point: 0, lower: 0, upper: 0, passed: 0, total: 0, z };
  }
  const safePassed = Math.max(0, Math.min(total, passed));
  const p = safePassed / total;
  const z2 = z * z;
  const denom = 1 + z2 / total;
  const center = (p + z2 / (2 * total)) / denom;
  const margin = (z / denom) * Math.sqrt((p * (1 - p)) / total + z2 / (4 * total * total));
  return {
    point: round(p, 6),
    lower: round(Math.max(0, center - margin), 6),
    upper: round(Math.min(1, center + margin), 6),
    passed: safePassed,
    total,
    z,
  };
}

export function computeHarnessUplift(smallLilkaScore: number, smallBaseScore: number): number {
  return round(smallLilkaScore - smallBaseScore, 6);
}

export function computeFrontierGapClosure(smallLilkaScore: number, smallBaseScore: number, frontierBaseScore: number): FrontierGapClosureResult {
  const closedGap = round(smallLilkaScore - smallBaseScore, 6);
  const baselineGap = round(frontierBaseScore - smallBaseScore, 6);
  if (baselineGap <= EPSILON) {
    return { gapClosurePct: null, closedGap, baselineGap, status: 'no_positive_gap' };
  }
  const gapClosurePct = round((closedGap / baselineGap) * 100, 2);
  let status: FrontierGapClosureResult['status'] = 'unchanged';
  if (gapClosurePct >= 100 - 1e-6) status = 'exceeded_frontier';
  else if (gapClosurePct > 0) status = 'closed';
  else if (gapClosurePct < 0) status = 'regressed';
  return { gapClosurePct, closedGap, baselineGap, status };
}

export function computeFrontierParityPct(smallLilkaScore: number, frontierBestPeerScore: number): number | null {
  if (frontierBestPeerScore <= EPSILON) return null;
  return round((smallLilkaScore / frontierBestPeerScore) * 100, 2);
}

export function computeCostEfficiencyRatio(frontierBaseUsdPerPass: number | null, smallLilkaUsdPerPass: number | null): number | null {
  if (frontierBaseUsdPerPass === null || smallLilkaUsdPerPass === null) return null;
  if (frontierBaseUsdPerPass <= 0 || smallLilkaUsdPerPass <= 0) return null;
  return round(frontierBaseUsdPerPass / smallLilkaUsdPerPass, 4);
}

function sampleCostPerPass(samples: readonly CostPassSample[]): number | null {
  let passes = 0;
  let totalCost = 0;
  for (const item of samples) {
    totalCost += item.costUsd;
    if (item.passed) passes += 1;
  }
  return passes > 0 ? totalCost / passes : null;
}

function resampleCostPerPass(samples: readonly CostPassSample[], rng: () => number): number | null {
  const n = samples.length;
  if (n === 0) return null;
  let passes = 0;
  let totalCost = 0;
  for (let i = 0; i < n; i++) {
    const picked = samples[Math.floor(rng() * n)];
    totalCost += picked.costUsd;
    if (picked.passed) passes += 1;
  }
  return passes > 0 ? totalCost / passes : null;
}

function collectBootstrapDistributions(
  baselineRuns: readonly CostPassSample[],
  treatmentRuns: readonly CostPassSample[],
  iterations: number,
  rng: () => number,
): { deltas: number[]; ratios: number[]; skipped: number } {
  if (baselineRuns.length === 0 || treatmentRuns.length === 0) {
    return { deltas: [], ratios: [], skipped: iterations };
  }
  const deltas: number[] = [];
  const ratios: number[] = [];
  let skipped = 0;
  for (let i = 0; i < iterations; i++) {
    const baseCpp = resampleCostPerPass(baselineRuns, rng);
    const treatCpp = resampleCostPerPass(treatmentRuns, rng);
    if (baseCpp === null || treatCpp === null) {
      skipped += 1;
      continue;
    }
    deltas.push(treatCpp - baseCpp);
    if (treatCpp > 0) ratios.push(baseCpp / treatCpp);
  }
  deltas.sort((a, b) => a - b);
  ratios.sort((a, b) => a - b);
  return { deltas, ratios, skipped };
}

function buildQuantileInterval(sorted: readonly number[], alpha: number, digits: number): [number, number] | null {
  if (sorted.length === 0) return null;
  return [round(quantile(sorted, alpha / 2), digits), round(quantile(sorted, 1 - alpha / 2), digits)];
}

export function bootstrapCostPerPassDelta(
  baselineRuns: readonly CostPassSample[],
  treatmentRuns: readonly CostPassSample[],
  options?: { iterations?: number; seed?: number; alpha?: number },
): BootstrapCostPerPassResult {
  const iterations = Math.max(100, Math.trunc(options?.iterations ?? 2_000));
  const seed = options?.seed ?? 20261222;
  const alpha = options?.alpha ?? 0.05;
  const baselineUsdPerPass = sampleCostPerPass(baselineRuns);
  const treatmentUsdPerPass = sampleCostPerPass(treatmentRuns);
  const observedDeltaUsdPerPass = baselineUsdPerPass !== null && treatmentUsdPerPass !== null ? round(treatmentUsdPerPass - baselineUsdPerPass, 6) : null;
  const { deltas, ratios, skipped } = collectBootstrapDistributions(baselineRuns, treatmentRuns, iterations, createSeededRng(seed));

  return {
    seed,
    iterations,
    validIterations: deltas.length,
    skippedZeroPassIterations: skipped,
    baselineUsdPerPass: baselineUsdPerPass !== null ? round(baselineUsdPerPass, 6) : null,
    treatmentUsdPerPass: treatmentUsdPerPass !== null ? round(treatmentUsdPerPass, 6) : null,
    observedDeltaUsdPerPass,
    deltaCi95: buildQuantileInterval(deltas, alpha, 6),
    observedEfficiencyRatio: computeCostEfficiencyRatio(baselineUsdPerPass, treatmentUsdPerPass),
    efficiencyRatioCi95: buildQuantileInterval(ratios, alpha, 4),
  };
}

function effectiveCostValue(point: ParetoPoint, costMetric: 'costPerTask' | 'costPerPass'): number {
  if (costMetric === 'costPerTask') return point.costPerTaskUsd;
  return point.costPerPassUsd === null ? Number.POSITIVE_INFINITY : point.costPerPassUsd;
}

function dominatesPoint(candidate: ParetoPoint, target: ParetoPoint, costMetric: 'costPerTask' | 'costPerPass'): boolean {
  const candCost = effectiveCostValue(candidate, costMetric);
  const targetCost = effectiveCostValue(target, costMetric);
  const scoreAtLeast = candidate.passRate >= target.passRate - EPSILON;
  const costAtMost = candCost <= targetCost + EPSILON;
  if (!scoreAtLeast || !costAtMost) return false;
  const strictlyBetterScore = candidate.passRate > target.passRate + EPSILON;
  const strictlyLowerCost = Number.isFinite(candCost) && (!Number.isFinite(targetCost) || candCost < targetCost - EPSILON);
  return strictlyBetterScore || strictlyLowerCost;
}

export function extractParetoFrontier(points: readonly ParetoPoint[], costMetric: 'costPerTask' | 'costPerPass' = 'costPerTask'): ParetoFrontierResult {
  const frontier: ParetoPoint[] = [];
  const dominated: DominatedParetoPoint[] = [];

  for (const point of points) {
    const dominators = points.filter((other) => other.id !== point.id && dominatesPoint(other, point, costMetric)).map((other) => other.id);
    if (dominators.length === 0) {
      frontier.push(point);
    } else {
      dominated.push({ point, dominatedBy: dominators });
    }
  }

  frontier.sort((a, b) => {
    const costDiff = effectiveCostValue(a, costMetric) - effectiveCostValue(b, costMetric);
    if (Math.abs(costDiff) > EPSILON) return costDiff;
    return b.passRate - a.passRate;
  });

  return { costMetric, frontier, dominated };
}

export function computeRecordCostUsd(record: ParetoNormalizedRunRecord, config?: BenchmarkConfig): number {
  if (typeof record.costUsdOverride === 'number' && Number.isFinite(record.costUsdOverride)) {
    return round(record.costUsdOverride, 6);
  }
  const pricing = resolveParetoModelPricing(record.model, record.tier, config?.models ?? {});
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

function normalizeArtifactKey(value: string): string {
  const lowered = value.trim().replaceAll('\\', '/').toLowerCase();
  if (lowered.startsWith('line:')) return lowered;
  const base = lowered.split('/').pop() ?? lowered;
  return base.replace(/\.[^.]+$/, '');
}

interface TrackedStepArtifact {
  key: string;
  kind: 'line' | 'agent' | 'other';
  createdStep: number;
  aliases: Set<string>;
  reused: boolean;
}

function classifyCreatedArtifactKind(lowered: string): TrackedStepArtifact['kind'] {
  if (lowered.startsWith('db:line/')) return 'line';
  if (lowered.startsWith('db:agent/')) return 'agent';
  return 'other';
}

function markInvokedArtifactsReused(tracked: readonly TrackedStepArtifact[], invokedKeys: readonly string[], step: number, reusedLineSteps: Set<number>): void {
  const tokenSet = new Set(invokedKeys);
  for (const item of tracked) {
    if (step <= item.createdStep) continue;
    if (![...item.aliases].some((alias) => tokenSet.has(alias))) continue;
    item.reused = true;
    if (item.kind === 'line') reusedLineSteps.add(item.createdStep);
  }
}

function registerCreatedStepArtifacts(tracked: TrackedStepArtifact[], createdItems: readonly string[], invokedKeys: readonly string[], step: number): void {
  const newLines: TrackedStepArtifact[] = [];
  for (const created of createdItems) {
    const lowered = created.trim().toLowerCase();
    const key = normalizeArtifactKey(created);
    if (tracked.some((item) => item.key === key && item.createdStep === step)) continue;
    const entry: TrackedStepArtifact = {
      key,
      kind: classifyCreatedArtifactKind(lowered),
      createdStep: step,
      aliases: new Set([key, lowered]),
      reused: false,
    };
    tracked.push(entry);
    if (entry.kind === 'line') newLines.push(entry);
  }
  bindNewLineTokens(tracked, newLines, invokedKeys, step);
}

function bindNewLineTokens(
  tracked: readonly TrackedStepArtifact[],
  newLines: readonly TrackedStepArtifact[],
  invokedKeys: readonly string[],
  step: number,
): void {
  if (newLines.length === 0) return;
  for (const token of invokedKeys) {
    if (!token.startsWith('line:')) continue;
    if (tracked.some((item) => item.createdStep < step && item.aliases.has(token))) continue;
    for (const lineEntry of newLines) lineEntry.aliases.add(token);
  }
}

function collectStepArtifactReuse(records: readonly ParetoNormalizedRunRecord[]): { createdCount: number; reusedCount: number } {
  const ordered = [...records].filter((rec) => typeof rec.taskIndex === 'number').sort((a, b) => (a.taskIndex ?? 0) - (b.taskIndex ?? 0));
  const tracked: TrackedStepArtifact[] = [];
  const reusedLineSteps = new Set<number>();

  for (const rec of ordered) {
    if (!rec.selfAuthoring) continue;
    const step = rec.taskIndex ?? 0;
    const invokedKeys = [...rec.selfAuthoring.invokedCreatedTools, ...rec.selfAuthoring.triggeredCreatedHooks].map(normalizeArtifactKey);
    markInvokedArtifactsReused(tracked, invokedKeys, step, reusedLineSteps);
    registerCreatedStepArtifacts(tracked, rec.selfAuthoring.created, invokedKeys, step);
  }

  for (const item of tracked) {
    if (item.kind === 'agent' && reusedLineSteps.has(item.createdStep)) item.reused = true;
  }

  return {
    createdCount: tracked.length,
    reusedCount: tracked.filter((item) => item.reused).length,
  };
}

function fallbackCrossTaskReuseRate(records: readonly ParetoNormalizedRunRecord[]): number | null {
  const explicitRates = records.map((rec) => rec.crossTaskReuseRate).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  if (explicitRates.length > 0) {
    return round(Math.max(0, Math.min(1, meanNumber(explicitRates))), 6);
  }
  const totalCreated = records.reduce((acc, rec) => acc + rec.artifactsCreated, 0);
  if (totalCreated <= 0) return null;
  const totalInvoked = records.reduce((acc, rec) => acc + rec.artifactsInvoked, 0);
  return round(Math.min(1, totalInvoked / totalCreated), 6);
}

export function computeCrossTaskReuseRate(records: readonly ParetoNormalizedRunRecord[]): number | null {
  const stepReuse = collectStepArtifactReuse(records);
  if (stepReuse.createdCount > 0) return round(stepReuse.reusedCount / stepReuse.createdCount, 6);
  return fallbackCrossTaskReuseRate(records);
}

interface CellAccumulator {
  taskOutcomes: Map<string, boolean[]>;
  samples: CostPassSample[];
  durations: number[];
  passedRuns: number;
  localCount: number;
  localPassed: number;
  invTotal: number;
  invFailed: number;
  falsePositives: number;
  inputTokens: number;
  cachedTokens: number;
  retriesTotal: number;
  reworkLoopsTotal: number;
  artifactsCreated: number;
  artifactsInvoked: number;
}

function createCellAccumulator(): CellAccumulator {
  return {
    taskOutcomes: new Map<string, boolean[]>(),
    samples: [],
    durations: [],
    passedRuns: 0,
    localCount: 0,
    localPassed: 0,
    invTotal: 0,
    invFailed: 0,
    falsePositives: 0,
    inputTokens: 0,
    cachedTokens: 0,
    retriesTotal: 0,
    reworkLoopsTotal: 0,
    artifactsCreated: 0,
    artifactsInvoked: 0,
  };
}

function appendRecordToAccumulator(acc: CellAccumulator, rec: ParetoNormalizedRunRecord, config?: BenchmarkConfig): void {
  const taskKey = rec.dataset ? `${rec.dataset}:${rec.taskId}` : rec.taskId;
  const bucket = acc.taskOutcomes.get(taskKey) ?? [];
  bucket.push(rec.passed);
  acc.taskOutcomes.set(taskKey, bucket);

  acc.samples.push({ passed: rec.passed, costUsd: computeRecordCostUsd(rec, config) });
  acc.durations.push(rec.durationMs);
  acc.passedRuns += rec.passed ? 1 : 0;
  acc.localCount += typeof rec.localPassed === 'boolean' ? 1 : 0;
  acc.localPassed += rec.localPassed === true ? 1 : 0;
  acc.invTotal += rec.invariantsTotal;
  acc.invFailed += rec.invariantsFailed;
  acc.falsePositives += rec.falsePositiveCompletion ? 1 : 0;
  acc.inputTokens += rec.inputTokens;
  acc.cachedTokens += rec.cachedInputTokens;
  acc.retriesTotal += rec.retryCount ?? 0;
  acc.reworkLoopsTotal += rec.reworkCount ?? 0;
  acc.artifactsCreated += rec.artifactsCreated;
  acc.artifactsInvoked += rec.artifactsInvoked;
}

function summarizeCellGroup(records: readonly ParetoNormalizedRunRecord[], repeatsK: number, config?: BenchmarkConfig): ParetoCellSummary {
  const first = records[0];
  const acc = createCellAccumulator();
  for (const rec of records) appendRecordToAccumulator(acc, rec, config);

  const totalCostUsd = round(
    acc.samples.reduce((sum, item) => sum + item.costUsd, 0),
    6,
  );
  const count = records.length;

  return {
    id: `${first.tier}::${first.model}::${first.harness}`,
    tier: first.tier,
    model: first.model,
    harness: first.harness,
    runs: count,
    tasksEvaluated: acc.taskOutcomes.size,
    passedRuns: acc.passedRuns,
    passRate: count > 0 ? round(acc.passedRuns / count, 6) : 0,
    passAt1: computePassAt1(acc.taskOutcomes),
    passPowK: computePassPowK(acc.taskOutcomes, repeatsK),
    localPassRate: acc.localCount > 0 ? round(acc.localPassed / acc.localCount, 6) : null,
    wilson95: computeWilsonInterval(acc.passedRuns, count),
    invariantViolationRate: acc.invTotal > 0 ? round(acc.invFailed / acc.invTotal, 6) : 0,
    falsePositiveRate: count > 0 ? round(acc.falsePositives / count, 6) : 0,
    totalCostUsd,
    meanCostPerTaskUsd: count > 0 ? round(totalCostUsd / count, 6) : 0,
    usdPerPass: acc.passedRuns > 0 ? round(totalCostUsd / acc.passedRuns, 6) : null,
    cacheHitRate: acc.inputTokens > 0 ? round(acc.cachedTokens / acc.inputTokens, 6) : 0,
    medianDurationMs: round(median(acc.durations), 2),
    retriesTotal: acc.retriesTotal,
    reworkLoopsTotal: acc.reworkLoopsTotal,
    artifactsCreated: acc.artifactsCreated,
    artifactsInvoked: acc.artifactsInvoked,
    crossTaskReuseRate: computeCrossTaskReuseRate(records),
    samples: acc.samples,
  };
}

export function aggregateParetoMatrix(
  records: readonly ParetoNormalizedRunRecord[],
  options?: { repeatsK?: number; config?: BenchmarkConfig },
): ParetoCellSummary[] {
  const repeatsK = Math.max(1, Math.trunc(options?.repeatsK ?? options?.config?.budget.repeatsK ?? 1));
  const grouped = new Map<string, ParetoNormalizedRunRecord[]>();
  for (const rec of records) {
    const key = `${rec.tier}::${rec.model}::${rec.harness}`;
    const bucket = grouped.get(key) ?? [];
    bucket.push(rec);
    grouped.set(key, bucket);
  }
  const tierOrder = new Map(MODEL_TIERS.map((tier, idx) => [tier, idx]));
  return [...grouped.values()]
    .map((group) => summarizeCellGroup(group, repeatsK, options?.config))
    .sort((a, b) => (tierOrder.get(a.tier) ?? 9) - (tierOrder.get(b.tier) ?? 9) || a.harness.localeCompare(b.harness));
}

const PREFERRED_PEER_ORDER = ['claude-code', 'goose', 'opencode', 'codex', 'gemini-cli', 'aider', 'dsh'] as const;

function peerPreferenceRank(harness: string): number {
  const index = PREFERRED_PEER_ORDER.indexOf(harness as (typeof PREFERRED_PEER_ORDER)[number]);
  return index >= 0 ? index : PREFERRED_PEER_ORDER.length;
}

function isCanonicalLilkaHarness(harness: string): boolean {
  return harness === 'lilka-meta' || harness.startsWith('lilka-meta') || harness === 'lilka-line';
}

function isLegacyLilkaBaseHarness(harness: string): boolean {
  return harness.startsWith('lilka-base');
}

function isPeerHarness(harness: string): boolean {
  return !harness.startsWith('lilka-');
}

function pickBestCell(cells: readonly ParetoCellSummary[]): ParetoCellSummary | undefined {
  return [...cells].sort(
    (a, b) => b.passAt1 - a.passAt1 || peerPreferenceRank(a.harness) - peerPreferenceRank(b.harness) || a.meanCostPerTaskUsd - b.meanCostPerTaskUsd,
  )[0];
}

function pickCanonicalLilkaCell(tierCells: readonly ParetoCellSummary[]): ParetoCellSummary | undefined {
  const exact = tierCells.find((cell) => cell.harness === 'lilka-meta');
  if (exact) return exact;
  return pickBestCell(tierCells.filter((cell) => isCanonicalLilkaHarness(cell.harness)));
}

function pickPeerAnchorForTier(tierCells: readonly ParetoCellSummary[]): ParetoCellSummary | undefined {
  const peers = tierCells.filter((cell) => isPeerHarness(cell.harness));
  if (peers.length > 0) return pickBestCell(peers);
  const legacyBase = tierCells.filter((cell) => isLegacyLilkaBaseHarness(cell.harness));
  return pickBestCell(legacyBase);
}

function buildPairedComparisons(cells: readonly ParetoCellSummary[], seed: number): PairedComparisonSummary[] {
  const frontierCells = cells.filter((cell) => cell.tier === 'frontier');
  const frontierAnchor = pickPeerAnchorForTier(frontierCells);
  const comparisons: PairedComparisonSummary[] = [];

  for (const smallTier of ['workhorse', 'weak'] as const) {
    const tierCells = cells.filter((cell) => cell.tier === smallTier);
    const smallLilka = pickCanonicalLilkaCell(tierCells);
    const smallPeerRef = pickPeerAnchorForTier(tierCells);
    if (!smallLilka || !smallPeerRef) continue;

    const targetAnchor = frontierAnchor ?? (smallTier === 'weak' ? pickPeerAnchorForTier(cells.filter((cell) => cell.tier === 'workhorse')) : undefined);
    if (!targetAnchor) continue;

    comparisons.push({
      label: `${smallTier} (${smallLilka.harness}) vs ${targetAnchor.tier} (${targetAnchor.harness})`,
      smallTier,
      smallModel: smallLilka.model,
      smallLilkaHarness: smallLilka.harness,
      smallBaseHarness: smallPeerRef.harness,
      frontierTier: targetAnchor.tier,
      frontierModel: targetAnchor.model,
      frontierBaseHarness: targetAnchor.harness,
      harnessUpliftDelta: computeHarnessUplift(smallLilka.passAt1, smallPeerRef.passAt1),
      frontierGapClosure: computeFrontierGapClosure(smallLilka.passAt1, smallPeerRef.passAt1, targetAnchor.passAt1),
      frontierParityPct: computeFrontierParityPct(smallLilka.passAt1, targetAnchor.passAt1),
      costEfficiencyRatio: computeCostEfficiencyRatio(targetAnchor.usdPerPass, smallLilka.usdPerPass),
      scoreRatioToFrontier: targetAnchor.passAt1 > EPSILON ? round(smallLilka.passAt1 / targetAnchor.passAt1, 4) : null,
      bootstrapCostPerPass: bootstrapCostPerPassDelta(targetAnchor.samples, smallLilka.samples, { seed }),
    });
  }

  return comparisons;
}

function meanNumber(values: readonly number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((acc, value) => acc + value, 0) / values.length;
}

function computeSliceErrorRate(records: readonly ParetoNormalizedRunRecord[]): number {
  if (records.length === 0) return 0;
  const failed = records.filter((rec) => !rec.passed || rec.invariantsFailed > 0).length;
  return round(failed / records.length, 6);
}

function computeSliceInvariantRate(records: readonly ParetoNormalizedRunRecord[]): number {
  const total = records.reduce((acc, rec) => acc + rec.invariantsTotal, 0);
  const failed = records.reduce((acc, rec) => acc + rec.invariantsFailed, 0);
  return total > 0 ? round(failed / total, 6) : 0;
}

export function analyzeLayer2Compounding(records: readonly ParetoNormalizedRunRecord[], config?: BenchmarkConfig): Layer2CompoundingSummary {
  const stateful = records.filter((rec) => rec.layer === 'layer2_stateful' && typeof rec.taskIndex === 'number');
  const exactMetaRecords = stateful.filter((rec) => rec.harness === 'lilka-meta');
  const metaRecords = exactMetaRecords.length > 0 ? exactMetaRecords : stateful.filter((rec) => isCanonicalLilkaHarness(rec.harness));
  const steps = [...new Set(metaRecords.map((rec) => rec.taskIndex as number))].sort((a, b) => a - b);

  if (steps.length < 2) {
    return {
      available: false,
      metaHarness: metaRecords[0]?.harness ?? null,
      stepCount: steps.length,
      earlyMeanCostUsd: 0,
      lateMeanCostUsd: 0,
      costTrendDeltaUsd: 0,
      earlyErrorRate: 0,
      lateErrorRate: 0,
      errorTrendDelta: 0,
      crossTaskReuseRate: null,
      baselineEarlyInvariantViolationRate: null,
      baselineLateInvariantViolationRate: null,
    };
  }

  const splitIndex = Math.max(1, Math.floor(steps.length / 2));
  const earlySteps = new Set(steps.slice(0, splitIndex));
  const lateSteps = new Set(steps.slice(splitIndex));

  const earlyMeta = metaRecords.filter((rec) => earlySteps.has(rec.taskIndex as number));
  const lateMeta = metaRecords.filter((rec) => lateSteps.has(rec.taskIndex as number));
  const earlyMeanCostUsd = round(meanNumber(earlyMeta.map((rec) => computeRecordCostUsd(rec, config))), 6);
  const lateMeanCostUsd = round(meanNumber(lateMeta.map((rec) => computeRecordCostUsd(rec, config))), 6);
  const earlyErrorRate = computeSliceErrorRate(earlyMeta);
  const lateErrorRate = computeSliceErrorRate(lateMeta);

  const baselineStateful = stateful.filter((rec) => !isCanonicalLilkaHarness(rec.harness));
  const earlyBase = baselineStateful.filter((rec) => earlySteps.has(rec.taskIndex as number));
  const lateBase = baselineStateful.filter((rec) => lateSteps.has(rec.taskIndex as number));

  return {
    available: true,
    metaHarness: metaRecords[0]?.harness ?? null,
    stepCount: steps.length,
    earlyMeanCostUsd,
    lateMeanCostUsd,
    costTrendDeltaUsd: round(lateMeanCostUsd - earlyMeanCostUsd, 6),
    earlyErrorRate,
    lateErrorRate,
    errorTrendDelta: round(lateErrorRate - earlyErrorRate, 6),
    crossTaskReuseRate: computeCrossTaskReuseRate(metaRecords),
    baselineEarlyInvariantViolationRate: earlyBase.length > 0 ? computeSliceInvariantRate(earlyBase) : null,
    baselineLateInvariantViolationRate: lateBase.length > 0 ? computeSliceInvariantRate(lateBase) : null,
  };
}

function formatPctText(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function formatTierDominanceLine(
  tier: ModelTier,
  meta: ParetoCellSummary,
  peerRef: ParetoCellSummary | undefined,
  legacyBase: ParetoCellSummary | undefined,
): string {
  const peerText = peerRef ? `${peerRef.harness} ${formatPctText(peerRef.passAt1)}` : 'N/A';
  const legacySuffix = legacyBase ? `, legacyRef=${legacyBase.harness} ${formatPctText(legacyBase.passAt1)}` : '';
  return `${tier}: ${meta.harness} pass@1=${formatPctText(meta.passAt1)} (pass^k=${formatPctText(meta.passPowK)}, invViol=${formatPctText(meta.invariantViolationRate)}) vs bestPeer=${peerText}${legacySuffix}`;
}

function peerChecksPassed(meta: ParetoCellSummary, bestPeer: ParetoCellSummary | undefined): { passOk: boolean; invOk: boolean } {
  if (!bestPeer) return { passOk: true, invOk: true };
  return {
    passOk: meta.passAt1 >= bestPeer.passAt1 - EPSILON && meta.passPowK >= bestPeer.passPowK - EPSILON,
    invOk: meta.invariantViolationRate <= bestPeer.invariantViolationRate + EPSILON,
  };
}

function classifyTierDominanceOutcome(
  meta: ParetoCellSummary,
  bestPeer: ParetoCellSummary | undefined,
  legacyBase: ParetoCellSummary | undefined,
): 'passed' | 'partial' | 'failed' {
  const peer = peerChecksPassed(meta, bestPeer);
  const legacyBeat = legacyBase !== undefined && meta.passAt1 > legacyBase.passAt1 + EPSILON;
  if ((!legacyBase || legacyBeat) && peer.passOk && peer.invOk) return 'passed';
  if ((bestPeer && peer.passOk) || legacyBeat) return 'partial';
  return 'failed';
}

function evaluateSingleTierDominance(tier: ModelTier, group: readonly ParetoCellSummary[]): { outcome: 'passed' | 'partial' | 'failed'; line: string } {
  const meta = pickCanonicalLilkaCell(group);
  const bestPeer = pickBestCell(group.filter((cell) => isPeerHarness(cell.harness)));
  const legacyBase = pickBestCell(group.filter((cell) => isLegacyLilkaBaseHarness(cell.harness)));
  if (!meta) return { outcome: 'failed', line: `${tier}: missing lilka-meta cell` };

  const outcome = classifyTierDominanceOutcome(meta, bestPeer, legacyBase);
  return { outcome, line: formatTierDominanceLine(tier, meta, bestPeer, legacyBase) };
}

function evaluateSameModelDominance(cells: readonly ParetoCellSummary[]): ThesisCriterionResult {
  const evaluatedTiers = (['workhorse', 'weak'] as const).filter((tier) => {
    const group = cells.filter((cell) => cell.tier === tier);
    return group.some((cell) => isCanonicalLilkaHarness(cell.harness)) && group.some((cell) => !isCanonicalLilkaHarness(cell.harness));
  });

  if (evaluatedTiers.length === 0) {
    return {
      name: 'Same-Model Dominance',
      status: 'insufficient_data',
      summary: 'Need both lilka-meta and same-model peer harnesses on workhorse or weak tier.',
      evidence: [],
    };
  }

  const tierResults = evaluatedTiers.map((tier) =>
    evaluateSingleTierDominance(
      tier,
      cells.filter((cell) => cell.tier === tier),
    ),
  );
  const passedTiers = tierResults.filter((item) => item.outcome === 'passed').length;
  const anyPositive = tierResults.some((item) => item.outcome === 'passed' || item.outcome === 'partial');
  let status: CriterionStatus = 'failed';
  if (passedTiers === evaluatedTiers.length) status = 'passed';
  else if (anyPositive) status = 'partial';

  return {
    name: 'Same-Model Dominance',
    status,
    summary: `${passedTiers}/${evaluatedTiers.length} small/workhorse tiers met same-model dominance.`,
    evidence: tierResults.map((item) => item.line),
  };
}

function meetsWorkhorseParetoTarget(comp: PairedComparisonSummary | undefined): boolean {
  if (!comp || comp.frontierParityPct === null || comp.costEfficiencyRatio === null) return false;
  return comp.frontierParityPct >= 85 - EPSILON && comp.costEfficiencyRatio >= 2.0 - EPSILON;
}

function meetsWeakGapTarget(comp: PairedComparisonSummary | undefined): boolean {
  if (!comp) return false;
  if (comp.frontierGapClosure.gapClosurePct !== null) {
    return comp.frontierGapClosure.gapClosurePct >= 50 - EPSILON;
  }
  return (
    comp.frontierGapClosure.status === 'no_positive_gap' &&
    comp.frontierParityPct !== null &&
    comp.frontierParityPct >= 85 - EPSILON &&
    comp.costEfficiencyRatio !== null &&
    comp.costEfficiencyRatio >= 2.0 - EPSILON
  );
}

function formatComparisonEvidenceLine(comp: PairedComparisonSummary, frontierIds: ReadonlySet<string>): string {
  const onFrontier = frontierIds.has(`${comp.smallTier}::${comp.smallModel}::${comp.smallLilkaHarness}`);
  const gapText = comp.frontierGapClosure.gapClosurePct !== null ? `${comp.frontierGapClosure.gapClosurePct.toFixed(1)}%` : comp.frontierGapClosure.status;
  const ratioText = comp.costEfficiencyRatio !== null ? `${comp.costEfficiencyRatio.toFixed(2)}x` : 'N/A';
  const parityText = comp.frontierParityPct !== null ? `${comp.frontierParityPct.toFixed(1)}%` : 'N/A';
  return `${comp.label}: frontierParity=${parityText}, gapClosure=${gapText}, costEfficiency=${ratioText}, onParetoFrontier=${onFrontier}`;
}

function evaluateParetoWin(comparisons: readonly PairedComparisonSummary[], paretoByCostPerPass: ParetoFrontierResult): ThesisCriterionResult {
  if (comparisons.length === 0) {
    return {
      name: 'Pareto Frontier Win',
      status: 'insufficient_data',
      summary: 'Need at least two model tiers (e.g., workhorse + frontier or weak + workhorse) to evaluate Pareto frontier dominance.',
      evidence: [],
    };
  }

  const frontierIds = new Set(paretoByCostPerPass.frontier.map((pt) => pt.id));
  const passed =
    meetsWorkhorseParetoTarget(comparisons.find((item) => item.smallTier === 'workhorse')) ||
    meetsWeakGapTarget(comparisons.find((item) => item.smallTier === 'weak'));
  const anyOnFrontier = comparisons.some((comp) => frontierIds.has(`${comp.smallTier}::${comp.smallModel}::${comp.smallLilkaHarness}`));
  const anyUplift = comparisons.some((comp) => comp.harnessUpliftDelta > 0);

  let status: CriterionStatus = 'failed';
  if (passed) status = 'passed';
  else if (anyOnFrontier && anyUplift) status = 'partial';

  return {
    name: 'Pareto Frontier Win',
    status,
    summary:
      status === 'passed'
        ? 'Smaller tier + Lilka met the Pareto efficiency / frontier gap closure target.'
        : 'Smaller tier + Lilka did not yet hit >=85% Frontier score at <=50% USD/Pass or >=50% weak-tier gap closure.',
    evidence: comparisons.map((comp) => formatComparisonEvidenceLine(comp, frontierIds)),
  };
}

function buildLayer2EvidenceLines(compounding: Layer2CompoundingSummary): string[] {
  const sign = compounding.costTrendDeltaUsd >= 0 ? '+' : '';
  const reuseText = compounding.crossTaskReuseRate !== null ? formatPctText(compounding.crossTaskReuseRate) : 'N/A';
  const lines = [
    `Marginal cost early -> late: $${compounding.earlyMeanCostUsd.toFixed(4)} -> $${compounding.lateMeanCostUsd.toFixed(4)} (delta ${sign}$${compounding.costTrendDeltaUsd.toFixed(4)})`,
    `Error rate early -> late: ${formatPctText(compounding.earlyErrorRate)} -> ${formatPctText(compounding.lateErrorRate)}`,
    `Cross-Task Reuse Rate: ${reuseText} (target >= 70.0%)`,
  ];
  if (compounding.baselineEarlyInvariantViolationRate !== null && compounding.baselineLateInvariantViolationRate !== null) {
    lines.push(
      `Non-meta baseline invariant violation early -> late: ${formatPctText(compounding.baselineEarlyInvariantViolationRate)} -> ${formatPctText(compounding.baselineLateInvariantViolationRate)}`,
    );
  }
  return lines;
}

function evaluateLayer2Criterion(compounding: Layer2CompoundingSummary): ThesisCriterionResult {
  if (!compounding.available) {
    return {
      name: 'Layer 2 Compounding',
      status: 'insufficient_data',
      summary: 'No multi-step Layer 2 stateful runs (t=1..N with >=2 steps) for lilka-meta were present.',
      evidence: [],
    };
  }

  const reuseOk = compounding.crossTaskReuseRate !== null && compounding.crossTaskReuseRate >= 0.7 - EPSILON;
  const trendsOk = compounding.costTrendDeltaUsd <= EPSILON && compounding.errorTrendDelta <= EPSILON;
  let status: CriterionStatus = 'failed';
  if (reuseOk && trendsOk) status = 'passed';
  else if (reuseOk || trendsOk) status = 'partial';

  return {
    name: 'Layer 2 Compounding',
    status,
    summary:
      status === 'passed'
        ? 'Layer 2 meta-harness achieved >=70% cross-task reuse with decreasing marginal cost and error trend.'
        : 'Layer 2 compounding targets were not fully met across reuse, cost, and error trends.',
    evidence: buildLayer2EvidenceLines(compounding),
  };
}

function computeOverallVerdict(criteria: readonly ThesisCriterionResult[]): OverallThesisVerdict {
  const actionable = criteria.filter((item) => item.status !== 'insufficient_data');
  if (actionable.length === 0) return 'INSUFFICIENT_DATA';
  if (actionable.every((item) => item.status === 'passed')) return 'PROVEN';
  if (actionable.some((item) => item.status === 'passed' || item.status === 'partial')) return 'PARTIALLY_PROVEN';
  return 'NOT_PROVEN';
}

export function evaluateThesisVerdict(
  records: readonly ParetoNormalizedRunRecord[],
  options?: { repeatsK?: number; config?: BenchmarkConfig; bootstrapSeed?: number },
): ThesisEvaluation {
  const cells = aggregateParetoMatrix(records, options);
  const paretoPoints: ParetoPoint[] = cells.map((cell) => ({
    id: cell.id,
    tier: cell.tier,
    model: cell.model,
    harness: cell.harness,
    passRate: cell.passAt1,
    costPerTaskUsd: cell.meanCostPerTaskUsd,
    costPerPassUsd: cell.usdPerPass,
  }));

  const paretoByCostPerTask = extractParetoFrontier(paretoPoints, 'costPerTask');
  const paretoByCostPerPass = extractParetoFrontier(paretoPoints, 'costPerPass');
  const comparisons = buildPairedComparisons(cells, options?.bootstrapSeed ?? 20261222);
  const layer2Compounding = analyzeLayer2Compounding(records, options?.config);

  const criteria: ThesisCriterionResult[] = [
    evaluateSameModelDominance(cells),
    evaluateParetoWin(comparisons, paretoByCostPerPass),
    evaluateLayer2Criterion(layer2Compounding),
  ];

  return {
    overallVerdict: computeOverallVerdict(criteria),
    criteria,
    cells,
    paretoByCostPerTask,
    paretoByCostPerPass,
    comparisons,
    layer2Compounding,
  };
}
