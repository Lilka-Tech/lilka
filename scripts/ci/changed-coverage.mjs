import { execFileSync, spawnSync } from 'node:child_process';

export const criticalRoots = [
  'src/server/lilka/messages/',
  'src/server/shared/database/',
  'src/server/lilka/filesystem/',
  'src/server/api/marketplace/',
  'src/server/api/billing/',
];

export function addedLines(diff) {
  const lines = [];
  for (const match of diff.matchAll(/^@@ .*?\+(\d+)(?:,(\d+))? @@/gm)) {
    const first = Number(match[1]);
    const count = Number(match[2] ?? 1);
    for (let line = first; line < first + count; line++) lines.push(String(line));
  }
  return lines;
}

export function assertChangedCoverage(coverage, changes) {
  const missed = [];
  for (const [file, lines] of changes) {
    if (!lines.length) continue; // Deletions have no new executable lines.
    const measured = coverage.get(file);
    if (!measured) throw new Error(`Changed critical source was never measured: ${file}`);
    for (const line of lines) {
      if (measured.lines.has(line) && !measured.lines.get(line)) missed.push(`${file}:${line}`);
    }
  }
  if (missed.length) throw new Error(`Uncovered changed critical lines:\n${missed.join('\n')}`);
}

export function checkChangedCoverage(coverage, base) {
  if (!base || /^0+$/.test(base)) {
    console.log('No comparison base: full suite and module coverage floors apply.');
    return;
  }
  if (spawnSync('git', ['cat-file', '-e', `${base}^{commit}`], { stdio: 'ignore' }).status !== 0) {
    console.log('Unavailable comparison base: full suite and module coverage floors apply.');
    return;
  }
  const names = execFileSync('git', ['diff', '--no-renames', '--name-only', '-z', base, '--', ...criticalRoots], { encoding: 'utf8' });
  const changes = names
    .split('\0')
    .filter(Boolean)
    .map((file) => [file, addedLines(execFileSync('git', ['diff', '-w', '--unified=0', base, '--', file], { encoding: 'utf8' }))]);
  assertChangedCoverage(coverage, changes);
  console.log(`Changed critical source coverage passed (${changes.length} files).`);
}
