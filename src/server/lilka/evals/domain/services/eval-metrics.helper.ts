import type { EvalRunSummary, EvalSuiteDefinition, EvalTrialVariant } from '../eval-suite.types';

export interface EvalTrialMetricSample {
  readonly caseId: string;
  readonly variant: EvalTrialVariant;
  readonly passed: boolean;
  readonly tokensIn: number;
  readonly tokensOut: number;
  readonly costUsd: number;
  readonly durationMs: number;
}

/**
 * Numerically stable unbiased estimator for pass@k:
 * 1 - C(n - c, k) / C(n, k), computed iteratively to avoid factorial overflow.
 */
export function computePassAtK(n: number, c: number, k: number): number {
  if (n <= 0 || k <= 0) return 0;
  const effectiveK = Math.min(k, n);
  if (c >= n) return 1;
  if (n - c < effectiveK) return 1;
  let ratio = 1;
  for (let i = 0; i < effectiveK; i += 1) {
    ratio *= (n - c - i) / (n - i);
  }
  return Math.max(0, Math.min(1, 1 - ratio));
}

/**
 * Reliability metric pass^k: probability that all k independent trials pass.
 */
export function computePassPowK(passRate: number, k: number): number {
  if (k <= 0) return 0;
  const clamped = Math.max(0, Math.min(1, passRate));
  return clamped ** k;
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function passRateForVariant(trials: readonly EvalTrialMetricSample[], variant: EvalTrialVariant): number | null {
  const subset = trials.filter((trial) => trial.variant === variant);
  if (subset.length === 0) return null;
  const passed = subset.filter((trial) => trial.passed).length;
  return round4(passed / subset.length);
}

function selectPrimaryVariant(trials: readonly EvalTrialMetricSample[]): EvalTrialVariant | null {
  if (trials.some((t) => t.variant === 'candidate')) return 'candidate';
  if (trials.some((t) => t.variant === 'with_skill')) return 'with_skill';
  return null;
}

function aggregateCasePassMetrics(scoredTrials: readonly EvalTrialMetricSample[], k: number): { passRate: number; passAtK: number; passPowK: number } {
  const byCase = new Map<string, EvalTrialMetricSample[]>();
  for (const trial of scoredTrials) {
    const list = byCase.get(trial.caseId) ?? [];
    list.push(trial);
    byCase.set(trial.caseId, list);
  }
  let passAtKSum = 0;
  let passPowKSum = 0;
  for (const group of byCase.values()) {
    const n = group.length;
    const c = group.filter((trial) => trial.passed).length;
    passAtKSum += computePassAtK(n, c, k);
    passPowKSum += computePassPowK(c / Math.max(1, n), k);
  }
  const caseCount = Math.max(1, byCase.size);
  return {
    passRate: scoredTrials.length > 0 ? round4(scoredTrials.filter((t) => t.passed).length / scoredTrials.length) : 0,
    passAtK: byCase.size > 0 ? round4(passAtKSum / caseCount) : 0,
    passPowK: byCase.size > 0 ? round4(passPowKSum / caseCount) : 0,
  };
}

function computeDelta(base: number | null, candidate: number | null): number | null {
  return base !== null && candidate !== null ? round4(candidate - base) : null;
}

function evaluateRunThresholds(params: {
  scoredCount: number;
  passRate: number;
  passPowK: number;
  costUsd: number;
  delta: number | null;
  thresholds?: EvalSuiteDefinition['thresholds'];
  isComparison?: boolean;
}): boolean {
  const { scoredCount, passRate, passPowK, costUsd, delta, thresholds, isComparison } = params;
  if (scoredCount === 0) return false;
  if (thresholds?.minPassRate !== undefined && passRate < thresholds.minPassRate) return false;
  if (thresholds?.minPassPowK !== undefined && passPowK < thresholds.minPassPowK) return false;
  if (thresholds?.maxCostUsd !== undefined && costUsd > thresholds.maxCostUsd) return false;
  if (isComparison && delta !== null && delta < 0) return false;
  if (thresholds?.minPassRate === undefined && thresholds?.minPassPowK === undefined && !isComparison) {
    return passRate === 1;
  }
  return true;
}

export function summarizeEvalRun(
  trials: readonly EvalTrialMetricSample[],
  options: { trialsPerCase: number; thresholds?: EvalSuiteDefinition['thresholds']; isComparison?: boolean },
): EvalRunSummary {
  const k = Math.max(1, options.trialsPerCase);
  const primaryVariant = selectPrimaryVariant(trials);
  const scoredTrials = primaryVariant ? trials.filter((trial) => trial.variant === primaryVariant) : trials;
  const { passRate, passAtK, passPowK } = aggregateCasePassMetrics(scoredTrials, k);

  const baselinePassRate = passRateForVariant(trials, 'baseline');
  const candidatePassRate = passRateForVariant(trials, 'candidate');
  const delta = computeDelta(baselinePassRate, candidatePassRate);

  const withoutSkillPassRate = passRateForVariant(trials, 'without_skill');
  const withSkillPassRate = passRateForVariant(trials, 'with_skill');
  const skillLift = computeDelta(withoutSkillPassRate, withSkillPassRate);

  const tokensIn = trials.reduce((acc, trial) => acc + trial.tokensIn, 0);
  const tokensOut = trials.reduce((acc, trial) => acc + trial.tokensOut, 0);
  const costUsd = round4(trials.reduce((acc, trial) => acc + trial.costUsd, 0));
  const durationMs = trials.reduce((acc, trial) => acc + trial.durationMs, 0);
  const thresholdPassed = evaluateRunThresholds({
    scoredCount: scoredTrials.length,
    passRate,
    passPowK,
    costUsd,
    delta,
    thresholds: options.thresholds,
    isComparison: options.isComparison,
  });

  return {
    totalTrials: trials.length,
    passedTrials: trials.filter((trial) => trial.passed).length,
    passRate,
    passAtK,
    passPowK,
    ...(baselinePassRate !== null ? { baselinePassRate } : {}),
    ...(candidatePassRate !== null ? { candidatePassRate } : {}),
    ...(delta !== null ? { delta } : {}),
    ...(withoutSkillPassRate !== null ? { withoutSkillPassRate } : {}),
    ...(withSkillPassRate !== null ? { withSkillPassRate } : {}),
    ...(skillLift !== null ? { skillLift } : {}),
    thresholdPassed,
    tokensIn,
    tokensOut,
    costUsd,
    durationMs,
  };
}
