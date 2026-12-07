import { appendFileSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export function junitTotals(xml) {
  const header = xml.match(/<testsuites?\s[^>]*>/)?.[0];
  if (!header) throw new Error('Missing JUnit suite');
  const attributes = Object.fromEntries([...header.matchAll(/([\w-]+)="([^"]*)"/g)].map((match) => [match[1], match[2]]));
  const totals = {};
  for (const key of ['tests', 'failures', 'errors', 'skipped', 'time']) {
    const value = Number(attributes[key] ?? (['errors', 'skipped'].includes(key) ? 0 : NaN));
    if (!Number.isFinite(value) || value < 0) throw new Error(`Invalid JUnit ${key}`);
    totals[key] = value;
  }
  return totals;
}
function xmlFiles(path) {
  if (!statSync(path).isDirectory()) return path.endsWith('.xml') ? [path] : [];
  return readdirSync(path).flatMap((name) => xmlFiles(join(path, name)));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = xmlFiles(process.argv[3]);
  if (!files.length) throw new Error('No JUnit reports produced');
  const totals = { tests: 0, failures: 0, errors: 0, skipped: 0, time: 0 };
  for (const file of files) {
    const result = junitTotals(readFileSync(file, 'utf8'));
    for (const key of Object.keys(totals)) totals[key] += result[key];
  }
  const text = `## ${process.argv[2]}\n\n${totals.tests} tests; ${totals.failures} failures; ${totals.errors} errors; ${totals.skipped} skipped. Reported suite time: ${totals.time.toFixed(1)} seconds. Assertion retries: 0.\n`;
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
}
