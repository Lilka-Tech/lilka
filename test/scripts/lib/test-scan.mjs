import { readdirSync } from 'node:fs';
import { extname, join } from 'node:path';

export const TEST_ROOTS = ['test/unit', 'test/integration'];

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
  return [...new Set(TEST_ROOTS.flatMap(testFilesInDirectory))].sort();
}
