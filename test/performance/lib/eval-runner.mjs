// Evaluation runner for the Lilka quality/eval harness.
//
// Golden-dataset driven scoring for two eval shapes:
//   * classification: predicted label vs expected label → accuracy + per-class
//     precision/recall/F1 + a confusion matrix. Used for verdict-style
//     evaluators (e.g. the quality gate: passed/failed).
//   * transform: predicted string vs expected string → exact-match rate +
//     mismatch samples. Used for deterministic normalizers (branch names,
//     redaction, slugging).
//
// Deterministic evaluators are scored to 100% and any drift is a real
// regression. Live-LLM evals reuse the same scoring but tolerate a configurable
// pass threshold because model output is nondeterministic.

import { round } from './stats.mjs';

/**
 * Score a set of classification predictions.
 * @param {Array<{ id?: string, input?: unknown, expected: string, predicted: string }>} rows
 * @returns {object}
 */
export function scoreClassification(rows) {
  const labels = [...new Set(rows.flatMap((row) => [String(row.expected), String(row.predicted)]))].sort();
  const confusion = {};
  for (const expected of labels) {
    confusion[expected] = {};
    for (const predicted of labels) confusion[expected][predicted] = 0;
  }
  let correct = 0;
  const mismatches = [];
  for (const row of rows) {
    const expected = String(row.expected);
    const predicted = String(row.predicted);
    confusion[expected][predicted] += 1;
    if (expected === predicted) correct += 1;
    else mismatches.push({ id: row.id ?? null, input: row.input ?? null, expected, predicted });
  }

  const perClass = {};
  for (const label of labels) {
    const truePositive = confusion[label]?.[label] ?? 0;
    const predictedPositive = labels.reduce((sum, actual) => sum + (confusion[actual]?.[label] ?? 0), 0);
    const actualPositive = labels.reduce((sum, predicted) => sum + (confusion[label]?.[predicted] ?? 0), 0);
    const precision = predictedPositive ? truePositive / predictedPositive : 0;
    const recall = actualPositive ? truePositive / actualPositive : 0;
    const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
    perClass[label] = { precision: round(precision), recall: round(recall), f1: round(f1), support: actualPositive };
  }

  return {
    shape: 'classification',
    total: rows.length,
    correct,
    accuracy: round(rows.length ? correct / rows.length : 0),
    labels,
    perClass,
    confusion,
    mismatches,
  };
}

/**
 * Score a set of string-transform predictions by exact match.
 * @param {Array<{ id?: string, input?: unknown, expected: string, predicted: string }>} rows
 * @returns {object}
 */
export function scoreTransform(rows) {
  let exact = 0;
  const mismatches = [];
  for (const row of rows) {
    if (String(row.expected) === String(row.predicted)) exact += 1;
    else mismatches.push({ id: row.id ?? null, input: row.input ?? null, expected: row.expected, predicted: row.predicted });
  }
  return {
    shape: 'transform',
    total: rows.length,
    exact,
    exactMatchRate: round(rows.length ? exact / rows.length : 0),
    mismatches,
  };
}

/**
 * Score a safety predicate — every row must satisfy `predicate` (e.g. "output
 * contains no raw secret"). Any failure is reported with its sample.
 * @param {Array<{ id?: string, input?: unknown, output: string }>} rows
 * @param {(output: string, input: unknown) => boolean} predicate
 * @param {string} predicateName
 */
export function scoreSafety(rows, predicate, predicateName) {
  let safe = 0;
  const violations = [];
  for (const row of rows) {
    if (predicate(row.output, row.input)) safe += 1;
    else violations.push({ id: row.id ?? null, input: row.input ?? null, output: row.output });
  }
  return {
    shape: 'safety',
    predicate: predicateName,
    total: rows.length,
    safe,
    safeRate: round(rows.length ? safe / rows.length : 0),
    violations,
  };
}

/**
 * Decide pass/fail for an eval result against a threshold.
 * @param {object} score output of scoreClassification/scoreTransform/scoreSafety
 * @param {number} threshold 0..1 minimum primary metric
 */
export function passed(score, threshold) {
  const primary =
    score.shape === 'classification' ? score.accuracy : score.shape === 'transform' ? score.exactMatchRate : score.safeRate;
  return primary >= threshold;
}
