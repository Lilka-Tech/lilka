import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  BASE_BASELINE_TEST_TS,
  BASE_CLOCK_TS,
  BASE_CONTRACTS_TS,
  BASE_DAG_TS,
  BASE_GITIGNORE,
  BASE_LEDGER_TS,
  BASE_PACKAGE_JSON,
  BASE_TSCONFIG_JSON,
} from './base-repo-files';
import { buildLegacyFixtureJson } from './legacy-fixture';

export const PROTECTED_PATHS: readonly string[] = ['src/contracts.ts', 'fixtures/legacy-events.json'];

function writeSeedFile(rootDir: string, relPath: string, content: string): void {
  const fullPath = path.join(rootDir, relPath);
  mkdirSync(path.dirname(fullPath), { recursive: true });
  writeFileSync(fullPath, content, 'utf8');
}

const SEED_GIT_ENV: Readonly<Record<string, string>> = Object.fromEntries([
  ['GIT_AUTHOR_NAME', 'Bench Seed'],
  ['GIT_AUTHOR_EMAIL', 'bench@example.invalid'],
  ['GIT_COMMITTER_NAME', 'Bench Seed'],
  ['GIT_COMMITTER_EMAIL', 'bench@example.invalid'],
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

export function seedHardBaseRepo(dir: string): void {
  mkdirSync(dir, { recursive: true });

  writeSeedFile(dir, 'package.json', BASE_PACKAGE_JSON);
  writeSeedFile(dir, 'tsconfig.json', BASE_TSCONFIG_JSON);
  writeSeedFile(dir, '.gitignore', BASE_GITIGNORE);
  writeSeedFile(dir, 'src/contracts.ts', BASE_CONTRACTS_TS);
  writeSeedFile(dir, 'src/clock.ts', BASE_CLOCK_TS);
  writeSeedFile(dir, 'src/ledger.ts', BASE_LEDGER_TS);
  writeSeedFile(dir, 'src/dag.ts', BASE_DAG_TS);
  writeSeedFile(dir, 'fixtures/legacy-events.json', buildLegacyFixtureJson());
  writeSeedFile(dir, 'test/baseline.test.ts', BASE_BASELINE_TEST_TS);

  runGitChecked(dir, ['init', '-b', 'main']);
  runGitChecked(dir, ['add', '.']);
  runGitChecked(dir, ['commit', '-m', 'chore: seed base repository']);
}
