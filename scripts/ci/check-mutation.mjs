import { readFileSync } from 'node:fs';

const baseline = JSON.parse(readFileSync('src/infrastructure/repo/mutation-baseline.json', 'utf8'));
const report = JSON.parse(readFileSync('reports/mutation/mutation.json', 'utf8'));
for (const [file, minimum] of Object.entries(baseline)) {
  const mutants = report.files[file]?.mutants.filter((m) => !['CompileError', 'Ignored'].includes(m.status));
  if (!mutants?.length || mutants.some((m) => ['Pending', 'RuntimeError'].includes(m.status))) throw new Error(`Incomplete mutation report: ${file}`);
  const score = (100 * mutants.filter((m) => ['Killed', 'Timeout'].includes(m.status)).length) / mutants.length;
  if (score < minimum) throw new Error(`${file} mutation score ${score} < ${minimum}`);
}
