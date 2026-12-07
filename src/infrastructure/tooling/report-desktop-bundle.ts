import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { brotliCompressSync, gzipSync, constants as zlibConstants } from 'node:zlib';
import { assertBudget } from '../../../src/infrastructure/repo/scripts/ci/budgets.mjs';

const root = path.resolve(process.cwd());
const targets = ['dist', 'dist-lilka-runtime', 'src/client/lilka/dist-electron', 'dist-electron-out'];

function collect(directory: string, includeCompression = false): Array<{ path: string; bytes: number; gzipBytes?: number; brotliBytes?: number }> {
  if (!existsSync(directory)) return [];
  const files: Array<{ path: string; bytes: number; gzipBytes?: number; brotliBytes?: number }> = [];
  const visit = (current: string) => {
    for (const name of readdirSync(current)) {
      const absolute = path.join(current, name);
      const stat = statSync(absolute);
      if (stat.isDirectory()) visit(absolute);
      else {
        const compression = includeCompression && /\.(?:css|html|js|json|mjs)$/.test(name) ? readFileSync(absolute) : null;
        files.push({
          path: path.relative(root, absolute),
          bytes: stat.size,
          ...(compression
            ? {
                gzipBytes: gzipSync(compression).byteLength,
                brotliBytes: brotliCompressSync(compression, {
                  params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 4 },
                }).byteLength,
              }
            : {}),
        });
      }
    }
  };
  visit(directory);
  return files;
}

const sections = targets.map((target) => {
  const files = collect(path.join(root, target), target === 'dist').sort((left, right) => right.bytes - left.bytes);
  return {
    target,
    exists: files.length > 0,
    files: files.length,
    totalBytes: files.reduce((total, file) => total + file.bytes, 0),
    largestFiles: files.slice(0, 30),
  };
});

const manifestPath = path.join(root, 'dist/.vite/manifest.json');
if (!existsSync(manifestPath)) throw new Error('Renderer manifest missing; build the desktop before reporting');
const runtimeManifestPath = path.join(root, 'dist-lilka-runtime/runtime-manifest.json');
if (!existsSync(runtimeManifestPath)) throw new Error('Runtime manifest missing');
const runtimeManifest = JSON.parse(readFileSync(runtimeManifestPath, 'utf8'));
const installers = collect(path.join(root, 'dist-electron-out')).filter((file) => /\.(exe|dmg|zip|AppImage)$/.test(file.path));
if (installers.length === 0) throw new Error('No desktop installers found');
const initialRendererFiles = new Set<string>();
if (existsSync(manifestPath)) {
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Record<string, { file: string; imports?: string[]; isEntry?: boolean }>;
  const visit = (key: string) => {
    const entry = manifest[key];
    if (!entry || initialRendererFiles.has(entry.file)) return;
    initialRendererFiles.add(entry.file);
    for (const imported of entry.imports ?? []) visit(imported);
  };
  for (const [key, entry] of Object.entries(manifest)) if (entry.isEntry) visit(key);
}

const forbiddenInitialChunks = [...initialRendererFiles].filter((file) => /monaco|viewer-(?:pdf|office|spreadsheet)/i.test(file));
const metrics = {
  rendererBytes: [...initialRendererFiles].reduce((sum, file) => sum + statSync(path.join(root, 'dist', file)).size, 0),
  coreBytes: runtimeManifest.coreBytes,
  copilotBytes: runtimeManifest.copilotBytes,
  installerBytes: Math.max(...installers.map((file) => file.bytes)),
};
const baselinePath = path.join(root, `src/infrastructure/repo/bundle-baselines/${process.platform}-${process.arch}.json`);
const report = {
  metrics,
  generatedAt: new Date().toISOString(),
  platform: process.platform,
  arch: process.arch,
  initialRendererFiles: [...initialRendererFiles].sort(),
  forbiddenInitialChunks,
  sections,
};
const output = path.join(root, 'dist-bundle-report.json');
writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`);
console.info(JSON.stringify(report, null, 2));
if (forbiddenInitialChunks.length > 0) throw new Error(`Heavy viewer chunks leaked into renderer startup: ${forbiddenInitialChunks.join(', ')}`);

if (process.env.LILKA_BUNDLE_MEASURE_ONLY !== 'true') {
  if (!existsSync(baselinePath)) throw new Error(`Bundle baseline missing: ${baselinePath}`);
  assertBudget(metrics, JSON.parse(readFileSync(baselinePath, 'utf8')), 0.05);
}
