import path from 'node:path';
export function diagnosticKey(finding, root = process.cwd()) {
  const file = finding.filePath ?? finding.path ?? '';
  return [path.isAbsolute(file) ? path.relative(root, file) : file, finding.rule ?? finding.name, finding.severity, finding.message ?? finding.exceeded].join(
    '|',
  );
}
export function qualitySnapshot(react, nest, fallow) {
  const scores = {
    react: react.summary?.score,
    nest: nest.score?.value,
    fallow: fallow.health_score?.score,
  };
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
const SEVERITY_RANK = {
  info: 0,
  warning: 1,
  moderate: 2,
  high: 3,
  critical: 4,
};
const DIMENSIONS = {
  cyclomatic: ['cyclomatic'],
  cognitive: ['cognitive'],
  both: ['cyclomatic', 'cognitive'],
  crap: ['crap'],
  cyclomatic_crap: ['cyclomatic', 'crap'],
  cognitive_crap: ['cognitive', 'crap'],
  all: ['cyclomatic', 'cognitive', 'crap'],
};

function parseComplexKey(key) {
  const parts = key.split('|');
  if (parts.length !== 4) return null;
  return {
    file: parts[0],
    name: parts[1],
    severity: parts[2],
    dimension: parts[3],
  };
}

function complexityImproved(baseline, current) {
  if (baseline.file !== current.file || baseline.name !== current.name) return false;
  const baselineSeverity = SEVERITY_RANK[baseline.severity] ?? Number.MAX_SAFE_INTEGER;
  const currentSeverity = SEVERITY_RANK[current.severity] ?? Number.MAX_SAFE_INTEGER;
  if (currentSeverity > baselineSeverity) return false;
  const baselineDimensions = DIMENSIONS[baseline.dimension];
  const currentDimensions = DIMENSIONS[current.dimension];
  return Boolean(baselineDimensions && currentDimensions?.every((dimension) => baselineDimensions.includes(dimension)));
}

export function assertQualityBaseline(current, baseline) {
  for (const [tool, score] of Object.entries(current.scores))
    if (!Number.isFinite(baseline.scores?.[tool]) || score < baseline.scores[tool])
      throw new Error(`${tool} score regressed: ${score} < ${baseline.scores?.[tool]}`);
  const remaining = [];
  for (const key of baseline.diagnostics) remaining.push(key);
  const added = [];
  for (const key of current.diagnostics) {
    const exact = remaining.indexOf(key);
    if (exact >= 0) {
      remaining.splice(exact, 1);
      continue;
    }
    const currentComplex = parseComplexKey(key);
    if (!currentComplex) {
      added.push(key);
      continue;
    }
    const improvedIndex = remaining.findIndex((candidate) => {
      const baselineComplex = parseComplexKey(candidate);
      return baselineComplex && complexityImproved(baselineComplex, currentComplex);
    });
    if (improvedIndex >= 0) remaining.splice(improvedIndex, 1);
    else added.push(key);
  }
  if (added.length) throw new Error(`New quality violations:\n${added.join('\n')}`);
}
