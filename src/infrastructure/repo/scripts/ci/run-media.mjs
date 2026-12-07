import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';

const files = JSON.parse(readFileSync('src/infrastructure/repo/scripts/ci/media-tests.json', 'utf8'));
mkdirSync('reports/media', { recursive: true });
for (const [index, file] of files.entries()) {
  const result = spawnSync(
    'bun',
    [
      'test/scripts/run-bounded-command.mjs',
      'bun',
      '--config=src/infrastructure/repo/configs/bunfig.toml',
      'test',
      '--concurrency=1',
      '--timeout=30000',
      '--reporter=junit',
      `--reporter-outfile=reports/media/${index}.xml`,
      file,
    ],
    { stdio: 'inherit', env: { ...process.env, OMP_NUM_THREADS: '2' } },
  );
  if (result.status !== 0) process.exit(result.status ?? 1);
}
