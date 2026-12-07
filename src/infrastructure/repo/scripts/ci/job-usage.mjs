import { appendFileSync } from 'node:fs';

const jobs = [];
for (let page = 1; ; page++) {
  const response = await fetch(
    `https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}/jobs?per_page=100&page=${page}`,
    {
      headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json' },
    },
  );
  if (!response.ok) throw new Error(`Cannot measure runner duration: ${response.status}`);
  const data = await response.json();
  jobs.push(...data.jobs);
  if (data.jobs.length < 100) break;
}
const rows = jobs
  .filter((job) => job.started_at && job.completed_at && job.conclusion !== 'skipped')
  .map((job) => ({
    name: job.name,
    seconds: Math.max(0, (Date.parse(job.completed_at) - Date.parse(job.started_at)) / 1000),
    runner: job.labels.includes('self-hosted') ? 'deploy VPS' : 'hosted',
  }));
const hosted = rows.filter((row) => row.runner === 'hosted').reduce((sum, row) => sum + row.seconds, 0);
const text = `## Runner usage for ${process.env.GITHUB_SHA}\n\n| Job | Runner | Seconds |\n|---|---|---:|\n${rows.map((row) => `| ${row.name} | ${row.runner} | ${row.seconds} |`).join('\n')}\n\nHosted wall time: ${(hosted / 60).toFixed(2)} runner-minutes. Excludes this unfinished measurement job. This is execution time, not billed usage: compare the same impact, platforms, cache state and billing rules before claiming savings.\n`;
console.log(text);
appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
