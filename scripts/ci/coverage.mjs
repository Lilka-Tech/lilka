import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { assertCoverage } from './budgets.mjs';
import { checkChangedCoverage } from './changed-coverage.mjs';
import { readCoverage } from './lcov.mjs';

const roots = {
  generation: 'src/server/lilka/messages/',
  persistence: 'src/server/lilka/database/',
  filesystem: 'src/server/lilka/filesystem/',
  marketplace: 'src/server/api/marketplace/',
  billing: 'src/server/api/billing/',
};
const combined = readCoverage(process.argv[2] ?? 'reports/test/coverage');
const metrics = {};
for (const [module, root] of Object.entries(roots)) {
  const entries = [...combined].filter(([file]) => file.startsWith(root)).map(([, value]) => value);
  const lines = entries.flatMap((e) => [...e.lines.values()]);
  const functionsFound = entries.reduce((n, e) => n + e.functionsFound, 0);
  const functionsHit = entries.reduce((n, e) => n + e.functionsHit, 0);
  if (!lines.length || !functionsFound) throw new Error(`No measured coverage for ${module}`);
  metrics[module] = {
    lines: lines.filter(Boolean).length / lines.length,
    functions: functionsHit / functionsFound,
  };
}
mkdirSync('reports/coverage', { recursive: true });
writeFileSync('reports/coverage/current.json', `${JSON.stringify(metrics, null, 2)}\n`);
console.log(JSON.stringify(metrics, null, 2));
const platform = process.argv.find((arg) => arg.startsWith('--baseline-platform='))?.split('=')[1] ?? process.platform;
if (!['linux', 'darwin', 'win32'].includes(platform)) throw new Error('Invalid coverage platform');
if (!process.argv.includes('--measure-only'))
  assertCoverage(metrics, JSON.parse(readFileSync(`src/infrastructure/repo/coverage-baselines/${platform}.json`, 'utf8')));

if (!process.argv.includes('--measure-only')) checkChangedCoverage(combined, process.env.CI_BASE_SHA);
