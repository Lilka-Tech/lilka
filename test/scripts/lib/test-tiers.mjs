import { existsSync, readFileSync } from 'node:fs';

/** @typedef {'pure' | 'sqlite' | 'postgres' | 'native-history' | 'e2e'} TestTier */

/** @type {Record<TestTier, string>} */
export const TIER_LETTERS = {
  pure: 'A',
  sqlite: 'B',
  postgres: 'C',
  'native-history': 'D',
  e2e: 'E',
};

/** @type {Record<TestTier, number>} */
export const TIER_CONCURRENCY = {
  pure: 8,
  sqlite: 2,
  postgres: 1,
  'native-history': 1,
  e2e: 1,
};

/** Shared in-memory DB + filesystem fixtures; must not run cases in parallel within the file. */
const SQLITE_FILE_CONCURRENCY_OVERRIDES = new Map([['test/integration/server/lilka/projects/project-snapshot-comprehensive.integration.test.ts', 1]]);

/** Patterns indicating a test mutates process-wide module/global/env state and needs its own Bun process. */
const PROCESS_ISOLATION_PATTERN =
  /\b(?:mock\.module\s*\(|new\s+Window\s*\(|GlobalRegistrator|process\.chdir\s*\(|process\.env\.[A-Z0-9_]+\s*=|delete\s+process\.env\.|globalThis\.[A-Za-z0-9_$]+\s*=|Object\.assign\s*\(\s*globalThis\b|Object\.defineProperty\s*\(\s*globalThis\b|Bun\.serve\s*\(|createServer\s*\(|Test\.createTestingModule\s*\(|new\s+DataSource\s*\(|createLilkaSqliteDataSource\s*\(|lilkaSqliteTypeOrmRoot\s*\(|new\s+Database\s*\()/;

/** Patterns indicating a unit test actually touches SQLite/TypeORM/NestJS/HTTP/child-process infra. */
const SQLITE_INFRA_PATTERN =
  /\b(?:new\s+DataSource\s*\(|createLilkaSqliteDataSource\s*\(|lilkaSqliteTypeOrmRoot\s*\(|new\s+Database\s*\(|Test\.createTestingModule\s*\(|TypeOrmModule\.forRoot)/;

/**
 * @param {string} filePath
 * @param {string | undefined} [content]
 * @returns {string | null}
 */
function readFileSource(filePath, content) {
  if (typeof content === 'string') return content;
  if (!existsSync(filePath)) return null;
  try {
    return readFileSync(filePath, 'utf8');
  } catch {
    return null;
  }
}

/**
 * @param {TestTier} tier
 * @param {string} filePath
 * @returns {number}
 */
export function fileBatchConcurrency(tier, filePath) {
  const normalized = filePath.replaceAll('\\', '/');
  if (tier === 'sqlite') {
    const override = SQLITE_FILE_CONCURRENCY_OVERRIDES.get(normalized);
    if (override !== undefined) return override;
  }
  return tierConcurrency(tier);
}

/**
 * Native history tests exercise desktop activity capture, private storage, or OS-level hooks.
 * @param {string} filePath
 * @returns {boolean}
 */
export function isNativeHistoryTest(filePath) {
  const normalized = filePath.replaceAll('\\', '/');

  if (normalized.startsWith('test/integration/server/lilka/history/')) {
    return true;
  }

  if (normalized.startsWith('test/integration/server/lilka/') && /\/history-.*\.test\.ts$/.test(normalized)) {
    return true;
  }

  return false;
}

/**
 * Bun reuses one process per invocation. Isolate integration/e2e/native-history suites and
 * any unit test that mutates module mocks, `globalThis`, `process.env`, or spins up DB/HTTP servers.
 * Clean deterministic unit tests run in directory batches for 5–8x lower process-spawn overhead.
 * @param {string} filePath
 * @param {string | undefined} [content]
 * @returns {boolean}
 */
export function requiresFileIsolation(filePath, content) {
  const normalized = filePath.replaceAll('\\', '/');
  if (isNativeHistoryTest(normalized)) return true;
  if (normalized.startsWith('test/integration/')) return true;
  if (normalized.startsWith('test/e2e/')) return true;
  if (normalized.startsWith('test/unit/scripts/')) return true;

  const source = readFileSource(normalized, content);
  if (source === null) {
    return normalized.startsWith('test/unit/client/') || normalized.startsWith('test/unit/server/lilka/');
  }

  return PROCESS_ISOLATION_PATTERN.test(source);
}

/**
 * @param {string} filePath
 * @param {string | undefined} [content]
 * @returns {TestTier}
 */
export function classifyTestTier(filePath, content) {
  const normalized = filePath.replaceAll('\\', '/');

  if (normalized.startsWith('test/e2e/')) return 'e2e';
  if (normalized.startsWith('test/integration/server/api/promoted-from-unit/')) return 'sqlite';
  if (
    normalized.startsWith('test/integration/server/cloud/') ||
    normalized.startsWith('test/integration/server/api/') ||
    normalized.startsWith('test/integration/server/apps/') ||
    normalized === 'test/integration/server/marketplace/postgres-tenancy-billing.integration.test.ts'
  ) {
    return 'postgres';
  }
  if (isNativeHistoryTest(normalized)) return 'native-history';
  if (normalized.startsWith('test/integration/')) return 'sqlite';

  if (
    normalized.startsWith('test/unit/client/') ||
    normalized.startsWith('test/unit/shared/') ||
    normalized.startsWith('test/unit/contributions/') ||
    normalized.startsWith('test/unit/architecture/') ||
    normalized.startsWith('test/unit/tooling/') ||
    normalized.startsWith('test/unit/performance/') ||
    normalized.startsWith('test/unit/infrastructure/')
  ) {
    return 'pure';
  }

  if (normalized.startsWith('test/unit/server/')) {
    const source = readFileSource(normalized, content);
    if (source !== null && SQLITE_INFRA_PATTERN.test(source)) {
      return 'sqlite';
    }
    return 'pure';
  }

  return 'sqlite';
}

/** @param {string} filePath @returns {TestTier} */
export const tierForFile = classifyTestTier;

/**
 * @param {TestTier} tier
 * @returns {number}
 */
export function tierConcurrency(tier) {
  return TIER_CONCURRENCY[tier] ?? 1;
}

/** @returns {TestTier[]} */
export function tierExecutionOrder() {
  return ['pure', 'sqlite', 'postgres', 'native-history', 'e2e'];
}
