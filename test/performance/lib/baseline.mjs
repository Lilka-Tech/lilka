// Baseline capture and regression detection for the Lilka performance harness.
//
// A "baseline" is a committed JSON snapshot of a suite's headline metrics.
// Comparing a fresh run against the baseline lets CI (or a human) flag
// regressions with a configurable tolerance, while accounting for measurement
// noise via the per-case coefficient of variation.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { BASELINES_DIR, ensureDir } from './reporters.mjs';
import { round } from './stats.mjs';

/**
 * Reduce a full suite report to the stable metrics we track over time.
 * @param {object} report runSuite() output
 */
export function extractBaseline(report) {
  return {
    suite: report.suite,
    kind: report.kind,
    capturedAt: new Date().toISOString(),
    environment: report.environment,
    cases: Object.fromEntries(
      (report.results ?? []).map((result) => [
        result.name,
        {
          opsPerSecond: result.opsPerSecond,
          medianMs: result.latencyMs?.median ?? null,
          p95Ms: result.latencyMs?.p95 ?? null,
          covPercent: result.latencyMs?.covPercent ?? null,
          heapUsedDeltaMiB: result.memory?.heapUsedDeltaMiB ?? null,
        },
      ]),
    ),
  };
}

export function baselinePath(suiteLabel) {
  return path.join(BASELINES_DIR, `${suiteLabel}.baseline.json`);
}

/** Persist a baseline for a suite. Explicit action — never automatic. */
export function saveBaseline(report, suiteLabel) {
  ensureDir(BASELINES_DIR);
  const filePath = baselinePath(suiteLabel);
  writeFileSync(filePath, `${JSON.stringify(extractBaseline(report), null, 2)}\n`);
  return filePath;
}

export function loadBaseline(suiteLabel) {
  const filePath = baselinePath(suiteLabel);
  if (!existsSync(filePath)) return null;
  return JSON.parse(readFileSync(filePath, 'utf8'));
}

/**
 * Compare a fresh report against a stored baseline.
 *
 * A case is a regression when throughput drops (or latency rises) by more than
 * `tolerancePercent`, AND the change exceeds the measured noise floor
 * (max CoV of the two runs). This avoids flagging jitter as a regression.
 *
 * @param {object} report fresh runSuite() output
 * @param {object|null} baseline loadBaseline() output
 * @param {{ tolerancePercent?: number }} [options]
 */
export function compareToBaseline(report, baseline, options = {}) {
  const tolerancePercent = options.tolerancePercent ?? 15;
  if (!baseline) {
    return { hasBaseline: false, inconclusive: true, regressions: [], improvements: [], comparisons: [] };
  }

  const incompatible = ['platform', 'arch', 'runtime', 'cpuModel'].filter(
    (key) => !baseline.environment?.[key] || baseline.environment[key] !== report.environment?.[key],
  );
  if (incompatible.length)
    return {
      hasBaseline: true,
      inconclusive: true,
      reason: `Environment differs: ${incompatible.join(', ')}`,
      regressions: [],
      improvements: [],
      comparisons: [],
    };

  const comparisons = [];
  const regressions = [];
  const improvements = [];

  for (const result of report.results ?? []) {
    const base = baseline.cases?.[result.name];
    if (!base || base.opsPerSecond == null || !result.opsPerSecond) continue;

    const deltaPercent = round(((result.opsPerSecond - base.opsPerSecond) / base.opsPerSecond) * 100);
    const noiseFloor = Math.max(result.latencyMs?.covPercent ?? 0, base.covPercent ?? 0, 5);
    const comparison = {
      name: result.name,
      baselineOpsPerSecond: base.opsPerSecond,
      currentOpsPerSecond: result.opsPerSecond,
      deltaPercent,
      noiseFloorPercent: round(noiseFloor),
    };
    comparisons.push(comparison);

    if (deltaPercent < -tolerancePercent && Math.abs(deltaPercent) > noiseFloor) {
      regressions.push(comparison);
    } else if (deltaPercent > tolerancePercent && Math.abs(deltaPercent) > noiseFloor) {
      improvements.push(comparison);
    }
  }

  return {
    hasBaseline: true,
    inconclusive: comparisons.length !== (report.results ?? []).length || comparisons.length === 0,
    tolerancePercent,
    baselineCapturedAt: baseline.capturedAt,
    regressions,
    improvements,
    comparisons,
  };
}

/** Render a comparison result to a short Markdown block. */
export function comparisonToMarkdown(comparison) {
  if (!comparison.hasBaseline) return '_No baseline captured yet. Run with `--update-baseline` to create one._\n';
  if (comparison.inconclusive) return `Inconclusive comparison: ${comparison.reason ?? 'missing or invalid cases'}.\n`;
  const lines = [`### Regression check (tolerance ±${comparison.tolerancePercent}%)`, ''];
  if (comparison.regressions.length === 0) {
    lines.push('✅ No regressions detected.');
  } else {
    lines.push('❌ Regressions:');
    for (const item of comparison.regressions) {
      lines.push(`- \`${item.name}\`: ${item.deltaPercent}% (baseline ${item.baselineOpsPerSecond} → ${item.currentOpsPerSecond} ops/s)`);
    }
  }
  if (comparison.improvements.length) {
    lines.push('', '🚀 Improvements:');
    for (const item of comparison.improvements) {
      lines.push(`- \`${item.name}\`: +${item.deltaPercent}%`);
    }
  }
  return `${lines.join('\n')}\n`;
}
