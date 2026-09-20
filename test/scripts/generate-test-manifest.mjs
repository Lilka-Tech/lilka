import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectTestFiles } from './lib/test-scan.mjs';
import { classifyTestTier, fileBatchConcurrency, requiresFileIsolation, tierConcurrency } from './lib/test-tiers.mjs';

const MANIFEST_PATH = resolve('test/test-manifest.json');

/**
 * @param {string} file
 * @param {ReturnType<typeof classifyTestTier>} tier
 */
function createFileBatch(file, tier) {
  return {
    id: `${tier}:file:${file}`,
    tier,
    mode: 'file',
    paths: [file],
    concurrency: fileBatchConcurrency(tier, file),
    files: [file],
  };
}

/**
 * @param {string[]} files
 */
export function buildManifestBatches(files) {
  /** @type {Map<string, { tier: ReturnType<typeof classifyTestTier>, files: string[] }>} */
  const directoryGroups = new Map();
  /** @type {Array<{ id: string, tier: ReturnType<typeof classifyTestTier>, mode: 'directory' | 'file', paths: string[], concurrency: number, files: string[] }>} */
  const batches = [];

  for (const file of files) {
    const tier = classifyTestTier(file);

    if (requiresFileIsolation(file)) {
      batches.push(createFileBatch(file, tier));
      continue;
    }

    const directory = dirname(file).replaceAll('\\', '/');
    const key = `${tier}:${directory}`;
    const group = directoryGroups.get(key) ?? { tier, files: [] };
    group.files.push(file);
    directoryGroups.set(key, group);
  }

  for (const [key, group] of [...directoryGroups.entries()].sort(([left], [right]) => left.localeCompare(right))) {
    const directory = key.slice(group.tier.length + 1);
    const sortedFiles = [...group.files].sort();
    batches.push({
      id: key,
      tier: group.tier,
      mode: 'directory',
      paths: [directory],
      concurrency: tierConcurrency(group.tier),
      files: sortedFiles,
    });
  }

  batches.sort((left, right) => left.id.localeCompare(right.id));
  return batches;
}

/**
 * @param {string[]} [files]
 */
export function buildManifest(files = collectTestFiles()) {
  const batches = buildManifestBatches(files);
  const manifestFiles = batches.flatMap((batch) => batch.files).sort();

  return {
    generatedAt: new Date().toISOString(),
    totalFiles: manifestFiles.length,
    totalBatches: batches.length,
    batches,
  };
}

/**
 * @param {string} [outputPath]
 * @param {string[]} [files]
 */
export function writeTestManifest(outputPath = MANIFEST_PATH, files = collectTestFiles()) {
  const manifest = buildManifest(files);
  writeFileSync(outputPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  return manifest;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const manifest = writeTestManifest();
  console.log(`[test-manifest] wrote ${MANIFEST_PATH} (${manifest.totalFiles} files, ${manifest.totalBatches} batches).`);
}
