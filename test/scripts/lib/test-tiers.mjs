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
const SQLITE_FILE_CONCURRENCY_OVERRIDES = new Map([
  ['test/integration/server/lilka/projects/project-snapshot-comprehensive.integration.test.ts', 1],
]);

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
 * @param {string} filePath
 * @returns {boolean}
 */
export function isNativeHistoryTest(filePath) {
  const normalized = filePath.replaceAll('\\', '/');

  if (normalized.startsWith('test/integration/server/lilka/') && /\/history-.*\.test\.ts$/.test(normalized)) {
    return true;
  }

  return normalized.startsWith('test/unit/server/lilka/modules/memories/') && /history|chronicle/.test(normalized);
}

/**
 * Bun reuses one process per invocation. These suites mutate module/global state and
 * must not share a process with other files (matches legacy per-file full suite).
 * @param {string} filePath
 * @returns {boolean}
 */
export function requiresFileIsolation(filePath) {
  const normalized = filePath.replaceAll('\\', '/');
  if (isNativeHistoryTest(normalized)) return true;
  if (normalized.startsWith('test/integration/')) return true;
  if (normalized.startsWith('test/e2e/')) return true;
  if (normalized.startsWith('test/unit/client/')) return true;
  if (normalized.startsWith('test/unit/scripts/')) return true;
  if (normalized.startsWith('test/unit/server/lilka/')) return true;
  return false;
}

/**
 * @param {string} filePath
 * @returns {TestTier}
 */
export function classifyTestTier(filePath) {
  const normalized = filePath.replaceAll('\\', '/');

  if (normalized.startsWith('test/e2e/')) return 'e2e';
  if (
    normalized.startsWith('test/integration/server/cloud/') ||
    normalized === 'test/integration/server/marketplace/postgres-tenancy-billing.integration.test.ts'
  )
    return 'postgres';
  if (isNativeHistoryTest(normalized)) return 'native-history';

  if (normalized.startsWith('test/unit/client/') || normalized.startsWith('test/unit/contributions/') || normalized.startsWith('test/unit/architecture/')) {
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

/** Keep opt-in exclusions explicit while leaving the default suite unchanged. */
export function includeTestBatch(batch, { excludePostgres = false, excludeMedia = false, excludeBenchmark = false, mediaTests = new Set() } = {}) {
  if (excludePostgres && batch.tier === 'postgres') return false;
  if (excludeMedia && batch.files.some((file) => mediaTests.has(file))) return false;
  return !excludeBenchmark || !batch.files.some((file) => file.includes('/benchmark/'));
}
