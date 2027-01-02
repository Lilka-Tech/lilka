import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { BASE_V2_CLOCK_TS, BASE_V2_CONTRACTS_TS, BASE_V2_GITIGNORE, BASE_V2_MONEY_TS, BASE_V2_PACKAGE_JSON, BASE_V2_TSCONFIG_JSON } from './base-repo-core';
import {
  BASE_V2_API_ROUTER_TS,
  BASE_V2_AUDIT_TS,
  BASE_V2_BASELINE_TEST_TS,
  BASE_V2_CONCURRENCY_TS,
  BASE_V2_DAG_TS,
  BASE_V2_LEDGER_TS,
  BASE_V2_MIGRATIONS_TS,
  BASE_V2_PERF_TS,
  BASE_V2_QUERY_TS,
  BASE_V2_SAGA_TS,
  BASE_V2_WAL_STORE_TS,
} from './base-repo-modules';
import { buildLegacyFixtureV2Json } from './legacy-fixture';

export const PROTECTED_PATHS_V2: readonly string[] = ['src/domain/contracts.ts', 'fixtures/legacy-events.json'];

function writeSeedFile(rootDir: string, relPath: string, content: string): void {
  const fullPath = path.join(rootDir, relPath);
  mkdirSync(path.dirname(fullPath), { recursive: true });
  writeFileSync(fullPath, content, 'utf8');
}

const SEED_GIT_ENV: Readonly<Record<string, string>> = Object.fromEntries([
  ['GIT_AUTHOR_NAME', 'Bench V2 Seed'],
  ['GIT_AUTHOR_EMAIL', 'bench-v2@example.invalid'],
  ['GIT_COMMITTER_NAME', 'Bench V2 Seed'],
  ['GIT_COMMITTER_EMAIL', 'bench-v2@example.invalid'],
  ['GIT_CONFIG_GLOBAL', '/dev/null'],
]);

function runGitChecked(cwd: string, args: readonly string[]): void {
  const proc = spawnSync('git', [...args], {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      ...SEED_GIT_ENV,
    },
  });
  if (proc.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed (${proc.status}): ${proc.stderr || proc.stdout}`);
  }
}

export const SEEDED_V2_FILES: Readonly<Record<string, string>> = {
  'package.json': BASE_V2_PACKAGE_JSON,
  'tsconfig.json': BASE_V2_TSCONFIG_JSON,
  '.gitignore': BASE_V2_GITIGNORE,
  'src/domain/contracts.ts': BASE_V2_CONTRACTS_TS,
  'src/domain/clock.ts': BASE_V2_CLOCK_TS,
  'src/domain/money.ts': BASE_V2_MONEY_TS,
  'src/storage/wal-store.ts': BASE_V2_WAL_STORE_TS,
  'src/scheduler/dag.ts': BASE_V2_DAG_TS,
  'src/ledger/ledger.ts': BASE_V2_LEDGER_TS,
  'src/migrations/upcaster.ts': BASE_V2_MIGRATIONS_TS,
  'src/storage/concurrency.ts': BASE_V2_CONCURRENCY_TS,
  'src/query/dsl.ts': BASE_V2_QUERY_TS,
  'src/api/router.ts': BASE_V2_API_ROUTER_TS,
  'src/audit/hash-chain.ts': BASE_V2_AUDIT_TS,
  'src/saga/coordinator.ts': BASE_V2_SAGA_TS,
  'src/perf/pipeline.ts': BASE_V2_PERF_TS,
  'test/baseline.test.ts': BASE_V2_BASELINE_TEST_TS,
};

export function seedHardV2BaseRepo(dir: string): void {
  mkdirSync(dir, { recursive: true });

  for (const [relPath, content] of Object.entries(SEEDED_V2_FILES)) {
    writeSeedFile(dir, relPath, content);
  }
  writeSeedFile(dir, 'fixtures/legacy-events.json', buildLegacyFixtureV2Json());

  runGitChecked(dir, ['init', '-b', 'main']);
  runGitChecked(dir, ['add', '.']);
  runGitChecked(dir, ['commit', '-m', 'chore: seed hard-stateful-v2 multi-module repository']);
}
