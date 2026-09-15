import path from 'node:path';
export function diagnosticKey(finding, root = process.cwd()) {
  const file = finding.filePath ?? finding.path ?? '';
  return [path.isAbsolute(file) ? path.relative(root, file) : file, finding.rule ?? finding.name, finding.severity, finding.message ?? finding.exceeded].join(
    '|',
  );
}
export function qualitySnapshot(react, nest, fallow) {
  const scores = { react: react.summary?.score, nest: nest.score?.value, fallow: fallow.health_score?.score };
  if (Object.values(scores).some((score) => !Number.isFinite(score))) throw new Error('Analyzer returned invalid scores');
  if (
    react.ok !== true ||
    (nest.ruleErrors?.length ?? 0) > 0 ||
    !Array.isArray(react.diagnostics) ||
    !Array.isArray(nest.diagnostics) ||
    !Array.isArray(fallow.findings)
  )
    throw new Error('Analyzer did not complete successfully');
  const diagnostics = [...react.diagnostics, ...nest.diagnostics, ...fallow.findings].map((f) => diagnosticKey(f)).sort();
  return { scores, diagnostics };
}
export function assertQualityBaseline(current, baseline) {
  for (const [tool, score] of Object.entries(current.scores))
    if (!Number.isFinite(baseline.scores?.[tool]) || score < baseline.scores[tool])
      throw new Error(`${tool} score regressed: ${score} < ${baseline.scores?.[tool]}`);
  const remaining = new Map();
  for (const key of baseline.diagnostics) remaining.set(key, (remaining.get(key) ?? 0) + 1);
  const added = [];
  for (const key of current.diagnostics) {
    const count = remaining.get(key) ?? 0;
    if (!count) added.push(key);
    else remaining.set(key, count - 1);
  }
  if (added.length) throw new Error(`New quality violations:\n${added.join('\n')}`);
}
