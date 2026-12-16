import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { classifyImpact } from './impact.mjs';

const complete = process.argv.includes('--full');
const base = process.argv.find((a) => a.startsWith('--base='))?.slice(7) ?? 'HEAD';
const diff = spawnSync('git', ['diff', '--no-renames', '--name-only', '-z', base], { encoding: 'utf8' });
const changed = diff.status === 0 ? diff.stdout.split('\0').filter(Boolean) : null;
// Include uncommitted and untracked work: HEAD alone cannot validate the current checkout.
const untracked = spawnSync('git', ['ls-files', '--others', '--exclude-standard', '-z'], { encoding: 'utf8' });
if (untracked.status !== 0) throw new Error('Cannot inspect untracked work');
const impact = classifyImpact([...(changed ?? []), ...untracked.stdout.split('\0').filter(Boolean)], complete || changed === null);
function run(command, args, env = {}) {
  const r = spawnSync(command, args, { stdio: 'inherit', env: { ...process.env, ...env } });
  if (r.status !== 0) process.exit(r.status ?? 1);
}
console.log(impact);
if (impact.quality) {
  run('bun', ['run', 'generate:check']);
  run('bun', ['run', 'check']);
  if (existsSync('.github/workflows')) run('actionlint', []);
}
if (impact.api && !process.env.DATABASE_URL) throw new Error('Provide DATABASE_URL for a dedicated PostgreSQL test database (never production).');
if (impact.desktop || impact.api || impact.native) {
  run('bun', ['run', 'test'], {
    CI: 'true',
    LILKA_REGENERATE_MANIFEST: 'true',
    LILKA_TEST_RUN_MUTATION: 'false',
    LILKA_TEST_EXCLUDE_POSTGRES: 'true',
    LILKA_TEST_EXCLUDE_MEDIA: 'true',
    LILKA_TEST_COVERAGE: 'true',
  });
}
if (impact.desktop || impact.native) {
  run('cargo', ['test', '--locked', '--manifest-path', 'src/infrastructure/native/test-runner/Cargo.toml', '--target-dir', 'output/native/test-runner']);
  run('bun', ['src/infrastructure/repo/scripts/ci/run-media.mjs']);
}
if (impact.api) {
  run('bun', ['run', 'db:migrate']);
  run('bun', [
    'test',
    '--concurrency=1',
    '--timeout=30000',
    '--coverage',
    '--coverage-reporter=lcov',
    '--coverage-dir=reports/test/coverage/postgres',
    'test/integration/server/cloud',
    'test/integration/server/marketplace/postgres-tenancy-billing.integration.test.ts',
  ]);
}

if (impact.desktop || impact.api || impact.native)
  run('node', ['src/infrastructure/repo/scripts/ci/coverage.mjs'], { CI_BASE_SHA: changed === null ? '' : base });

if (impact.website) {
  run('bun', ['run', 'check:website-assets']);
  run('bun', ['run', 'test:website']);
  run('bun', ['run', 'build:website']);
}
if (impact.desktop)
  run('bun', ['x', 'playwright', 'test', '--config', 'src/infrastructure/repo/configs/playwright.config.ts'], {
    LILKA_UI_SUITE: complete ? 'full' : 'smoke',
    CI: 'true',
  });
if (impact.security) {
  run('bun', ['audit', '--production', '--audit-level=high']);
  run('bun', ['src/infrastructure/repo/scripts/ci/sbom.mjs', 'reports/security/sbom.json']);
}
if (impact.mutation) run('bun', ['run', 'test:mutation']);

if (complete && impact.desktop) {
  run('bun', ['run', 'build:electron', '--publish', 'never']);
  run('bun', ['run', 'test:desktop-runtime']);
  run('bun', ['run', 'report:desktop-bundle']);
}
