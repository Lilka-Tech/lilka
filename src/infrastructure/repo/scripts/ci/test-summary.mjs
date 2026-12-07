import { appendFileSync, readFileSync } from 'node:fs';

const report = JSON.parse(readFileSync('reports/test/summary.json', 'utf8'));
const rows = report.batches
  .filter((b) => b.exit_code !== 0 || b.attempts > 1)
  .map((b) => `| ${b.id} | ${b.exit_code} | ${b.attempts} | ${(b.duration_ms / 1000).toFixed(1)} |`);
const text = `## Shard ${report.shard_index}/${report.shard_count}\n\n${report.passed}/${report.total_batches} batches passed; ${report.failed} failed. Summed batch time: ${(report.duration_ms / 1000).toFixed(1)} seconds. These are process batches, not individual test counts.\n\n| Batch | Exit | Attempts | Seconds |\n|---|---:|---:|---:|\n${rows.join('\n')}\n`;
console.log(text);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
