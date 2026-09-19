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
  const unmatched = [];
  for (const key of current.diagnostics) {
    const count = remaining.get(key) ?? 0;
    if (!count) unmatched.push(key);
    else remaining.set(key, count - 1);
  }
  const added = unmatched.filter((key) => !consumeComplexityImprovement(key, remaining));
  if (added.length) throw new Error(`New quality violations:\n${added.join('\n')}`);
}

const complexitySeverity = { moderate: 0, high: 1, critical: 2 };
const complexityDimensions = {
  cyclomatic: ['cyclomatic'],
  cognitive: ['cognitive'],
  crap: ['crap'],
  both: ['cyclomatic', 'cognitive'],
  cyclomatic_crap: ['cyclomatic', 'crap'],
  cognitive_crap: ['cognitive', 'crap'],
  all: ['cyclomatic', 'cognitive', 'crap'],
};

function complexityFinding(key) {
  const [file, name, severity, exceeded, ...extra] = key.split('|');
  const dimensions = complexityDimensions[exceeded];
  if (extra.length || !dimensions || complexitySeverity[severity] === undefined) return null;
  return { identity: `${file}|${name}`, severity: complexitySeverity[severity], dimensions };
}

function isComplexityImprovement(current, previous) {
  if (!current || !previous || current.identity !== previous.identity) return false;
  if (current.severity > previous.severity) return false;
  return current.dimensions.every((dimension) => previous.dimensions.includes(dimension));
}

function consumeComplexityImprovement(key, remaining) {
  const current = complexityFinding(key);
  const match = [...remaining].find(([previous, count]) => count > 0 && isComplexityImprovement(current, complexityFinding(previous)));
  if (!match) return false;
  remaining.set(match[0], match[1] - 1);
  return true;
}
