// Reporters for the Lilka performance harness.
//
// Writes machine-readable JSON (for baselines/CI diffing) and a human-readable
// Markdown summary. All output goes under test/performance/reports/ by default,
// which is git-ignored so local runs never pollute the tree.

import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const REPORTS_DIR = path.resolve(here, '..', 'reports');
export const BASELINES_DIR = path.resolve(here, '..', 'baselines');

/** Ensure a directory exists (recursive). */
export function ensureDir(dir) {
  mkdirSync(dir, { recursive: true });
}

/** Timestamp usable in filenames: 2026-09-05T20-46-00. */
export function fileTimestamp(date = new Date()) {
  return date.toISOString().replace(/:/g, '-').replace(/\..+$/, '');
}

/**
 * Persist a report as JSON and return the path written.
 * @param {object} report
 * @param {string} label short kebab-case label, e.g. "micro" or "macro-bootstrap"
 */
export function writeJsonReport(report, label) {
  ensureDir(REPORTS_DIR);
  const filePath = path.join(REPORTS_DIR, `${label}-${fileTimestamp()}.json`);
  writeFileSync(filePath, `${JSON.stringify(report, null, 2)}\n`);
  return filePath;
}

/** Format a Markdown table from rows of primitive cells. */
function markdownTable(headers, rows) {
  const head = `| ${headers.join(' | ')} |`;
  const sep = `| ${headers.map(() => '---').join(' | ')} |`;
  const body = rows.map((row) => `| ${row.map((cell) => String(cell)).join(' | ')} |`).join('\n');
  return [head, sep, body].join('\n');
}

/**
 * Render a microbenchmark suite report to Markdown.
 * @param {object} report result of runSuite()
 */
export function microbenchToMarkdown(report) {
  const rows = report.results.map((result) => [
    result.name,
    result.iterations,
    result.opsPerSecond?.toLocaleString?.() ?? result.opsPerSecond,
    result.latencyMs ? `${result.latencyMs.median}` : '—',
    result.latencyMs ? `${result.latencyMs.p95}` : '—',
    result.latencyMs ? `${result.latencyMs.p99}` : '—',
    result.latencyMs ? `${result.latencyMs.covPercent}%` : '—',
    result.cpu.cpuPercent,
    result.memory.heapUsedDeltaMiB,
  ]);
  return [
    `## ${report.suite}`,
    '',
    `- Runtime: ${report.environment.runtime} · ${report.environment.platform}/${report.environment.arch} · ${report.environment.cpus} cores`,
    `- Started: ${report.startedAt}`,
    '',
    markdownTable(
      ['case', 'iters', 'ops/sec', 'p50 ms', 'p95 ms', 'p99 ms', 'CoV', 'cpu%', 'heapΔ MiB'],
      rows,
    ),
    '',
  ].join('\n');
}

/**
 * Persist a Markdown report and return the path written.
 * @param {string} markdown
 * @param {string} label
 */
export function writeMarkdownReport(markdown, label) {
  ensureDir(REPORTS_DIR);
  const filePath = path.join(REPORTS_DIR, `${label}-${fileTimestamp()}.md`);
  writeFileSync(filePath, `${markdown}\n`);
  return filePath;
}

/**
 * Print a compact suite summary to stdout for immediate feedback.
 * @param {object} report
 */
export function printSuiteSummary(report) {
  process.stdout.write(`\n=== ${report.suite} (${report.kind}) ===\n`);
  for (const result of report.results ?? []) {
    const latency = result.latencyMs ? `p50=${result.latencyMs.median}ms p95=${result.latencyMs.p95}ms CoV=${result.latencyMs.covPercent}%` : '';
    process.stdout.write(`  ${result.name.padEnd(48)} ${String(Math.round(result.opsPerSecond)).padStart(12)} ops/s  ${latency}\n`);
  }
}
