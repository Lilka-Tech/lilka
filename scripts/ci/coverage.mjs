import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { assertCoverage } from './budgets.mjs';

const roots = {
  generation: 'src/server/lilka/messages/',
  persistence: 'src/server/lilka/database/',
  filesystem: 'src/server/lilka/filesystem/',
  marketplace: 'src/server/api/marketplace/',
  billing: 'src/server/api/billing/',
};
function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : e.name === 'lcov.info' ? [join(dir, e.name)] : [],
  );
}
const combined = new Map();
for (const file of files(process.argv[2] ?? 'reports/test/coverage'))
  for (const record of readFileSync(file, 'utf8').split('end_of_record')) {
    const source = record.match(/^SF:(.+)$/m)?.[1]?.replaceAll('\\', '/');
    if (!source) continue;
    const normalized = source.includes('/src/') ? source.slice(source.indexOf('/src/') + 1) : source;
    const entry = combined.get(normalized) ?? { lines: new Map(), functionsFound: 0, functionsHit: 0 };
    for (const line of record.split('\n')) {
      const data = line.match(/^DA:(\d+),(\d+)/);
      if (data) entry.lines.set(data[1], Math.max(entry.lines.get(data[1]) ?? 0, +data[2]));
      const found = line.match(/^FNF:(\d+)/);
      if (found) entry.functionsFound = Math.max(entry.functionsFound, +found[1]);
      const hit = line.match(/^FNH:(\d+)/);
      if (hit) entry.functionsHit = Math.max(entry.functionsHit, +hit[1]);
    }
    combined.set(normalized, entry);
  }
const metrics = {};
for (const [module, root] of Object.entries(roots)) {
  const entries = [...combined].filter(([file]) => file.startsWith(root)).map(([, value]) => value);
  const lines = entries.flatMap((e) => [...e.lines.values()]);
  const functionsFound = entries.reduce((n, e) => n + e.functionsFound, 0);
  const functionsHit = entries.reduce((n, e) => n + e.functionsHit, 0);
  if (!lines.length || !functionsFound) throw new Error(`No measured coverage for ${module}`);
  metrics[module] = { lines: lines.filter(Boolean).length / lines.length, functions: functionsHit / functionsFound };
}
mkdirSync('reports/coverage', { recursive: true });
writeFileSync('reports/coverage/current.json', JSON.stringify(metrics, null, 2) + '\n');
console.log(JSON.stringify(metrics, null, 2));
if (!process.argv.includes('--measure-only')) assertCoverage(metrics, JSON.parse(readFileSync('src/infrastructure/repo/coverage-baseline.json', 'utf8')));
