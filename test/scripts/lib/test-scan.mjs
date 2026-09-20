import { readdirSync } from 'node:fs';
import { extname, join } from 'node:path';

export const TEST_ROOTS = ['test/unit', 'test/integration', 'test/e2e/marketplace'];

export const EXPLICIT_E2E_FILES = [
  'test/e2e/lilka/agencies.e2e.test.ts',
  'test/e2e/lilka/agents.e2e.test.ts',
  'test/e2e/lilka/models.e2e.test.ts',
  'test/e2e/lilka/plugins.e2e.test.ts',
  'test/e2e/lilka/providers.e2e.test.ts',
  'test/e2e/lilka/skills.e2e.test.ts',
  'test/e2e/lilka/tasks.e2e.test.ts',
  'test/e2e/lilka/triggers.e2e.test.ts',
  'test/e2e/lilka/user-settings.e2e.test.ts',
  'test/e2e/lilka/server-workflows.e2e.test.ts',
  'test/e2e/lilka/cognitive-runtime/strategies.e2e.test.ts',
];

/**
 * @param {string} directory
 * @returns {string[]}
 */
function testFilesInDirectory(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const child = join(directory, entry.name);
    if (entry.isDirectory()) return testFilesInDirectory(child);
    if (!entry.isFile()) return [];
    const extension = extname(entry.name);
    return /\.test\.(ts|tsx)$/.test(entry.name) && (extension === '.ts' || extension === '.tsx') ? [child.replace(/\\/g, '/')] : [];
  });
}

/** @returns {string[]} */
export function collectTestFiles() {
  return [...new Set([...TEST_ROOTS.flatMap(testFilesInDirectory), ...EXPLICIT_E2E_FILES])].sort();
}
