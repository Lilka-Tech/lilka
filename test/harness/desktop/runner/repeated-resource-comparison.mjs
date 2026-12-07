import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { runQualitySmoke } from './quality-smoke-cli.mjs';
export const repeatedIdleObservation = Object.freeze({ visibleMs: 60000, hiddenMs: 60000, restoreMs: 60000 });
export function comparisonOrder(pairs = 5) {
  if (!Number.isSafeInteger(pairs) || pairs < 5 || pairs > 10) throw Error('COMPARISON_REQUIRES_5_TO_10_PAIRS');
  return Array.from({ length: pairs }, (_, pair) => ({ pair: pair + 1, order: pair % 2 ? ['candidate', 'baseline'] : ['baseline', 'candidate'] }));
}
export function summarizeDistribution(values, { minP95Samples = 1 } = {}) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (sorted.length !== values.length || !sorted.length) return { status: 'unavailable', count: sorted.length };
  const quantile = (q) => sorted[Math.ceil(q * sorted.length) - 1];
  return {
    status: 'observed',
    count: sorted.length,
    min: sorted[0],
    p50: quantile(0.5),
    mean: sorted.reduce((sum, value) => sum + value, 0) / sorted.length,
    p95: sorted.length >= minP95Samples ? quantile(0.95) : null,
    p95Status: sorted.length >= minP95Samples ? 'observed' : `unavailable-insufficient-min${minP95Samples}`,
    max: sorted.at(-1),
  };
}

export function extractComparisonMetrics(report) {
  const phase = (name) => report.phases.find((row) => row.phase === name)?.elapsedMs;
  const idle = report.quality?.idleResources?.visible;
  const ready = phase('ui-backend-endpoint-ready'),
    spawned = phase('app-spawned');
  const additional = {};
  for (const [state, prefix] of [
    ['hidden', 'hidden'],
    ['restored', 'restored'],
  ]) {
    const window = report.quality?.idleResources?.[state];
    additional[`${prefix}MeanCpuOneCorePercent`] = window?.meanCpuOneCorePercent;
    additional[`${prefix}EndSummedRssBytes`] = window?.endSummedRssBytes;
    additional[`${prefix}EndSummedPhysicalFootprintBytes`] = window?.endSummedPhysicalFootprintBytes;
  }
  return {
    ...additional,
    startupReadyMs: Number.isFinite(ready) && Number.isFinite(spawned) && ready >= spawned ? ready - spawned : undefined,
    orchestratorToReadyMs: ready,
    httpFirstVisibleMs: report.quality?.timings?.http?.[0]?.submitToVisibleMs,
    httpFirstDurableMs: report.quality?.timings?.http?.[0]?.submitToDurableObservedMs,
    acpFirstVisibleMs: report.quality?.timings?.acp?.[0]?.submitToVisibleMs,
    visibleMeanCpuOneCorePercent: idle?.meanCpuOneCorePercent,
    endSummedRssBytes: idle?.endSummedRssBytes,
    endSummedPhysicalFootprintBytes: idle?.endSummedPhysicalFootprintBytes,
    allIdentitiesStable: idle?.allIdentitiesStable,
  };
}
/** Runs only when root explicitly invokes it. Each sample uses a fresh H01 environment.
 * Alternating paired order reduces simple order bias; it does not remove host noise. */
export async function runRepeatedResourceComparison({ baseline, candidate, artifacts, pairs = 5, signal, run = runQualitySmoke }) {
  const plan = comparisonOrder(pairs);
  if (!baseline?.immutableReference || candidate?.immutableReference || !path.isAbsolute(artifacts) || !baseline.appPath || !candidate.appPath)
    throw Error('COMPARISON_PINNED_BASELINE_AND_CURRENT_CANDIDATE_REQUIRED');
  await mkdir(artifacts, { recursive: true });
  const report = {
    status: 'running',
    acceptanceScope: 'repeated-local-diagnostic-not-production-performance',
    pairs,
    order: 'alternating-AB-BA',
    samples: [],
    productionPerformanceAccepted: false,
    hostSharedCausalityEstablished: false,
    caveats: [
      'Visible is DOM observation, not paint.',
      'CPU100%=one logical core; sampled counters miss exited processes.',
      'Summed RSS is not exclusive physical RAM.',
      'No outlier removal; failures stop the campaign.',
      'Fresh databases per sample; cache/thermal state is not reset.',
    ],
  };
  const save = () => writeFile(path.join(artifacts, 'repeated-resource-comparison.json'), JSON.stringify(report, null, 2));
  await save();
  try {
    for (const pair of plan)
      for (const label of pair.order) {
        signal?.throwIfAborted();
        const spec = label === 'baseline' ? baseline : candidate;
        const result = await run({
          ...spec,
          idleResources: true,
          outerSeatbeltOnly: true,
          idleObservation: { ...repeatedIdleObservation },
          timeoutMs: 300000,
          signal,
        });
        if (result.status !== 'quality-passed-performance-inconclusive' || result.cleanup?.remaining !== 0 || result.cleanup?.status !== 'exit-confirmed')
          throw Error(`COMPARISON_SAMPLE_NOT_ACCEPTED:${label}`);
        const idle = result.quality?.idleResources;
        if (
          idle?.status !== 'passed' ||
          ['visible', 'hidden', 'restored'].some(
            (key) => idle[key]?.status !== 'observed' || !Number.isFinite(idle[key]?.elapsedMs) || idle[key].elapsedMs < 60000,
          ) ||
          Object.entries(repeatedIdleObservation).some(([key, value]) => idle.configured?.[key] !== value)
        )
          throw Error(`COMPARISON_IDLE_OBSERVATION_NOT_ACCEPTED:${label}`);
        const metrics = extractComparisonMetrics(result);
        report.samples.push({
          pair: pair.pair,
          label,
          artifacts: result.artifacts,
          status: result.status,
          cleanup: result.cleanup,
          idleObservation: idle,
          metrics,
        });
        await save();
      }
    const keys = [
      'startupReadyMs',
      'orchestratorToReadyMs',
      'httpFirstVisibleMs',
      'httpFirstDurableMs',
      'acpFirstVisibleMs',
      'visibleMeanCpuOneCorePercent',
      'endSummedRssBytes',
      'endSummedPhysicalFootprintBytes',
      'hiddenMeanCpuOneCorePercent',
      'hiddenEndSummedRssBytes',
      'hiddenEndSummedPhysicalFootprintBytes',
      'restoredMeanCpuOneCorePercent',
      'restoredEndSummedRssBytes',
      'restoredEndSummedPhysicalFootprintBytes',
    ];
    report.distributions = {};
    report.pairedDeltas = {};
    for (const key of keys) {
      const policy = { minP95Samples: ['startupReadyMs', 'orchestratorToReadyMs'].includes(key) ? 30 : 1 };
      report.distributions[key] = Object.fromEntries(
        ['baseline', 'candidate'].map((label) => [
          label,
          summarizeDistribution(
            report.samples.filter((sample) => sample.label === label).map((sample) => sample.metrics[key]),
            policy,
          ),
        ]),
      );
      report.pairedDeltas[key] = summarizeDistribution(
        plan.map(({ pair }) => {
          const a = report.samples.find((sample) => sample.pair === pair && sample.label === 'baseline')?.metrics[key],
            b = report.samples.find((sample) => sample.pair === pair && sample.label === 'candidate')?.metrics[key];
          return typeof a === 'number' && typeof b === 'number' ? b - a : NaN;
        }),
        policy,
      );
    }
    report.unavailableMetrics = keys.filter(
      (key) =>
        ['baseline', 'candidate'].some((label) => report.distributions[key][label].status !== 'observed') || report.pairedDeltas[key].status !== 'observed',
    );
    report.cpuIdentityWarnings = report.samples.flatMap((sample) =>
      ['visible', 'hidden', 'restored']
        .filter((state) => sample.idleObservation?.[state]?.allIdentitiesStable !== true)
        .map((state) => ({
          pair: sample.pair,
          label: sample.label,
          state,
          reason: 'CPU is a sampled lower bound; process identities changed or could not be verified',
        })),
    );
    report.status = 'diagnostic-comparison-complete';
    await save();
    return report;
  } catch (error) {
    report.status = 'failed';
    report.failure = String(error.message).slice(0, 1024);
    await save();
    throw error;
  }
}
