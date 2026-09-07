// Shared statistics helpers for the Lilka performance harness.
//
// Pure, dependency-free numeric utilities. Every function here is deterministic
// and side-effect free so it can be unit-reasoned about and reused across the
// micro / macro / memory / load suites.

/**
 * Percentile using the "nearest-rank" method on a copy of the samples.
 * @param {number[]} values
 * @param {number} fraction 0..1 (e.g. 0.95 for p95)
 * @returns {number}
 */
export function percentile(values, fraction) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((left, right) => left - right);
  const rank = Math.ceil(sorted.length * fraction) - 1;
  return sorted[Math.min(sorted.length - 1, Math.max(0, rank))];
}

/** @param {number[]} values */
export function mean(values) {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** @param {number[]} values */
export function median(values) {
  return percentile(values, 0.5);
}

/** @param {number[]} values */
export function min(values) {
  return values.length ? values.reduce((a, b) => Math.min(a, b), Infinity) : 0;
}

/** @param {number[]} values */
export function max(values) {
  return values.length ? values.reduce((a, b) => Math.max(a, b), -Infinity) : 0;
}

/**
 * Sample standard deviation (n-1). Falls back to 0 for < 2 samples.
 * @param {number[]} values
 */
export function stddev(values) {
  if (values.length < 2) return 0;
  const avg = mean(values);
  const variance = values.reduce((sum, value) => sum + (value - avg) ** 2, 0) / (values.length - 1);
  return Math.sqrt(variance);
}

/**
 * Coefficient of variation (%) — a normalized measure of run-to-run noise.
 * High CoV means the benchmark is unstable and its numbers are not trustworthy.
 * @param {number[]} values
 */
export function coefficientOfVariation(values) {
  const avg = mean(values);
  if (avg === 0) return 0;
  return (stddev(values) / avg) * 100;
}

/**
 * Median absolute deviation — a robust (outlier-resistant) spread measure.
 * @param {number[]} values
 */
export function medianAbsoluteDeviation(values) {
  if (values.length === 0) return 0;
  const med = median(values);
  return median(values.map((value) => Math.abs(value - med)));
}

/**
 * Least-squares linear regression slope of y over x. Used for heap/RSS growth
 * trend detection (bytes-per-iteration or bytes-per-ms).
 * @param {number[]} xs
 * @param {number[]} ys
 * @returns {{ slope: number, intercept: number, r2: number }}
 */
export function linearRegression(xs, ys) {
  const n = Math.min(xs.length, ys.length);
  if (n < 2) return { slope: 0, intercept: ys[0] ?? 0, r2: 0 };
  const meanX = mean(xs.slice(0, n));
  const meanY = mean(ys.slice(0, n));
  let covariance = 0;
  let varianceX = 0;
  let varianceY = 0;
  for (let index = 0; index < n; index += 1) {
    const dx = xs[index] - meanX;
    const dy = ys[index] - meanY;
    covariance += dx * dy;
    varianceX += dx * dx;
    varianceY += dy * dy;
  }
  const slope = varianceX === 0 ? 0 : covariance / varianceX;
  const intercept = meanY - slope * meanX;
  const r2 = varianceX === 0 || varianceY === 0 ? 0 : (covariance * covariance) / (varianceX * varianceY);
  return { slope, intercept, r2 };
}

/**
 * Full descriptive summary of a numeric sample set.
 * @param {number[]} values
 */
export function summarize(values) {
  return {
    count: values.length,
    min: round(min(values)),
    max: round(max(values)),
    mean: round(mean(values)),
    median: round(median(values)),
    p90: round(percentile(values, 0.9)),
    p95: round(percentile(values, 0.95)),
    p99: round(percentile(values, 0.99)),
    stddev: round(stddev(values)),
    covPercent: round(coefficientOfVariation(values)),
  };
}

/** Round to 4 significant decimals to keep JSON reports readable. */
export function round(value, decimals = 4) {
  if (!Number.isFinite(value)) return value;
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}
