import assert from 'node:assert/strict';
export function nativeMutationScore(report) {
  assert(Array.isArray(report.outcomes), 'Missing native mutation outcomes');
  assert.equal(report.outcomes[0]?.scenario, 'Baseline');
  assert.equal(report.outcomes[0]?.summary, 'Success', 'Native mutation baseline did not pass');
  const mutants = report.outcomes.slice(1);
  assert(mutants.length > 0, 'No native mutants');
  assert.equal(mutants.length, report.total_mutants, 'Native mutation report is incomplete');
  const valid = new Set(['CaughtMutant', 'MissedMutant', 'Timeout', 'Unviable']);
  if (mutants.some((outcome) => !valid.has(outcome.summary))) throw new Error('Native mutation execution failed');
  const viable = mutants.filter((outcome) => outcome.summary !== 'Unviable');
  if (!viable.length) throw new Error('Native mutation has no viable mutants');
  return (100 * viable.filter((outcome) => outcome.summary === 'CaughtMutant' || outcome.summary === 'Timeout').length) / viable.length;
}
export function assertNativeMutation(report, minimum) {
  const score = nativeMutationScore(report);
  if (!Number.isFinite(minimum) || score < minimum) throw new Error(`Native mutation ${score} below baseline ${minimum}`);
  return score;
}
