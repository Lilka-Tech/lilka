import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { changedFiles } from './impact.mjs';
import { mutationTargets } from './mutation-impact.mjs';

export function assertMutation(report, baseline) {
  const valid = new Set(['Killed', 'Survived', 'NoCoverage', 'Timeout', 'CompileError', 'Ignored']);
  for (const [file, minimum] of Object.entries(baseline)) {
    const outcomes = report.files?.[file]?.mutants;
    if (!Array.isArray(outcomes) || outcomes.some((m) => !valid.has(m.status))) throw new Error(`Incomplete mutation report: ${file}`);
    const mutants = outcomes.filter((m) => !['CompileError', 'Ignored'].includes(m.status));
    if (!mutants.length || !Number.isFinite(minimum) || minimum < 0 || minimum > 100) throw new Error(`Invalid mutation baseline/report: ${file}`);
    const score = (100 * mutants.filter((m) => ['Killed', 'Timeout'].includes(m.status)).length) / mutants.length;
    if (score < minimum) throw new Error(`${file} mutation score ${score} < ${minimum}`);
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const baseline = JSON.parse(readFileSync('src/infrastructure/repo/mutation-baseline.json', 'utf8'));
  const targets = mutationTargets(changedFiles(process.env.CI_BASE_SHA));
  assertMutation(JSON.parse(readFileSync('reports/mutation/mutation.json', 'utf8')), Object.fromEntries(targets.map((file) => [file, baseline[file]])));
}
