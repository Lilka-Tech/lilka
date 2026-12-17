import { type Dirent } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { extname, join, relative, resolve } from 'node:path';
import { Injectable } from '@nestjs/common';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import type {
  ExplorationOptionItem,
  ExplorationPack,
  ExplorationRuntimeContext,
  ExplorationToolDefinition,
} from '../../../domain/contracts/exploration-pack.contract';
import { canonicalizeExplorationArgs, normalizeRelativePathArg } from '../../../domain/services/canonical-args';
import { isSecretLikePath } from '../../../domain/services/entity-pool.service';

const IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'dist-electron',
  'dist-electron-out',
  'dist-lilka-runtime',
  'build',
  '.next',
  '.turbo',
  'target',
  'coverage',
  '.cache',
  '.venv',
  '__pycache__',
  'test-results',
]);

const CATEGORY_MATCHERS: Record<string, (relPath: string) => boolean> = {
  source: (p) => /\.(?:ts|tsx|js|jsx|mjs|cjs|py|go|rs|java|rb|cs)$/i.test(p) && !/(?:^|\/)(?:test|tests|__tests__)\/|\.test\.|\.spec\./i.test(p),
  tests: (p) => /(?:^|\/)(?:test|tests|__tests__)\/|\.test\.|\.spec\./i.test(p),
  configs: (p) => /(?:package\.json|tsconfig|biome|eslint|vite\.config|playwright|cargo\.toml|pyproject\.toml|\.(?:ya?ml|toml|json|ini))$/i.test(p),
  schemas: (p) => /(?:schema|dto|types?|contract|entity|model|migration)/i.test(p),
  routers: (p) => /(?:router|controller|route|handler|endpoint|api)/i.test(p),
  services: (p) => /(?:service|use-case|adapter|engine|runner|provider|manager)/i.test(p),
  docs: (p) => /\.(?:md|mdx|txt|rst)$/i.test(p),
};

const MAX_SCAN_ENTRIES = 1_500;
const MAX_READ_BYTES = 256 * 1024;

function normalizeRel(workspaceRoot: string, absolutePath: string): string {
  return relative(workspaceRoot, absolutePath).replaceAll('\\', '/') || '.';
}

function shouldSkipDirEntry(entry: Dirent, childRel: string): boolean {
  return entry.name === '.DS_Store' || (entry.isDirectory() && IGNORED_DIRS.has(entry.name)) || isSecretLikePath(childRel);
}

async function recordScannedFile(
  childAbs: string,
  childRel: string,
  name: string,
  extCounts: Map<string, number>,
  files: Array<{ rel: string; size: number }>,
): Promise<void> {
  const ext = extname(name).toLowerCase() || '(noext)';
  extCounts.set(ext, (extCounts.get(ext) ?? 0) + 1);
  const info = await stat(childAbs).catch(() => null);
  files.push({ rel: childRel, size: info?.size ?? 0 });
}

async function scanSingleDir(
  currentAbs: string,
  canonicalRoot: string,
  files: Array<{ rel: string; size: number }>,
  state: { visited: number },
): Promise<{ childCount: number; subDirs: string[]; topExts: string[] }> {
  const entries = await readdir(currentAbs, { withFileTypes: true }).catch(() => []);
  const extCounts = new Map<string, number>();
  const subDirs: string[] = [];
  let childCount = 0;

  for (const entry of entries) {
    if (state.visited >= MAX_SCAN_ENTRIES) break;
    const childAbs = join(currentAbs, entry.name);
    const childRel = normalizeRel(canonicalRoot, childAbs);
    if (shouldSkipDirEntry(entry, childRel)) continue;

    childCount += 1;
    state.visited += 1;
    if (entry.isDirectory()) subDirs.push(childAbs);
    else if (entry.isFile()) await recordScannedFile(childAbs, childRel, entry.name, extCounts, files);
  }
  const topExts = [...extCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([ext]) => ext);
  return { childCount, subDirs, topExts };
}

async function listDirBounded(
  workspaceRoot: string,
  relDir: string,
  maxDepth: number,
  fileValidator: FileValidationService,
): Promise<{ dirs: Array<{ rel: string; childCount: number; exts: string[] }>; files: Array<{ rel: string; size: number }> }> {
  const canonicalRoot = await fileValidator.validatePath(workspaceRoot, workspaceRoot);
  const validatedStart = await fileValidator.validatePath(relDir === '.' ? canonicalRoot : resolve(canonicalRoot, relDir), canonicalRoot);
  const dirs: Array<{ rel: string; childCount: number; exts: string[] }> = [];
  const files: Array<{ rel: string; size: number }> = [];
  const state = { visited: 0 };

  const walk = async (currentAbs: string, depth: number): Promise<void> => {
    if (state.visited >= MAX_SCAN_ENTRIES) return;
    const { childCount, subDirs, topExts } = await scanSingleDir(currentAbs, canonicalRoot, files, state);
    const currentRel = normalizeRel(canonicalRoot, currentAbs);
    if (currentRel !== '.' || depth === 0) dirs.push({ rel: currentRel, childCount, exts: topExts });
    if (depth < maxDepth) {
      for (const sub of subDirs) {
        if (state.visited >= MAX_SCAN_ENTRIES) break;
        await walk(sub, depth + 1);
      }
    }
  };

  await walk(validatedStart, 0);
  return { dirs, files };
}

function reachedMatchWalkLimit(visited: number, matchCount: number, maxMatches: number): boolean {
  return visited >= MAX_SCAN_ENTRIES * 2 || matchCount >= maxMatches;
}

async function walkMatchingPaths(
  workspaceRoot: string,
  relDir: string,
  predicate: (relPath: string) => boolean,
  fileValidator: FileValidationService,
  maxMatches = 120,
): Promise<string[]> {
  const canonicalRoot = await fileValidator.validatePath(workspaceRoot, workspaceRoot);
  const validatedStart = await fileValidator.validatePath(relDir === '.' ? canonicalRoot : resolve(canonicalRoot, relDir), canonicalRoot);
  const matches: string[] = [];
  let visited = 0;

  const walk = async (currentAbs: string, depth: number): Promise<void> => {
    if (depth > 8 || reachedMatchWalkLimit(visited, matches.length, maxMatches)) return;
    const entries = await readdir(currentAbs, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (reachedMatchWalkLimit(visited, matches.length, maxMatches)) break;
      const childAbs = join(currentAbs, entry.name);
      const childRel = normalizeRel(canonicalRoot, childAbs);
      if (shouldSkipDirEntry(entry, childRel)) continue;
      visited += 1;
      if (entry.isDirectory()) await walk(childAbs, depth + 1);
      else if (entry.isFile() && predicate(childRel)) matches.push(childRel);
    }
  };

  await walk(validatedStart, 0);
  return matches;
}

function computeLineWindow(total: number, sliceMode: string): { startIdx: number; endIdx: number } {
  if (sliceMode === 'mid_120') {
    const startIdx = Math.max(0, Math.floor(total / 2) - 60);
    return { startIdx, endIdx: Math.min(total, startIdx + 120) };
  }
  if (sliceMode === 'tail_120') return { startIdx: Math.max(0, total - 120), endIdx: total };
  if (sliceMode === 'full_300') return { startIdx: 0, endIdx: Math.min(total, 300) };
  return { startIdx: 0, endIdx: Math.min(total, 120) };
}

async function resolveRelativeImportPath(root: string, dirBase: string, spec: string): Promise<string | null> {
  const resolvedBase = resolve(root, dirBase, spec);
  const candidates = extname(spec) ? [resolvedBase] : [`${resolvedBase}.ts`, `${resolvedBase}.tsx`, `${resolvedBase}.js`, join(resolvedBase, 'index.ts')];
  for (const absCandidate of candidates) {
    const found = await stat(absCandidate).catch(() => null);
    if (!found?.isFile()) continue;
    const relCandidate = normalizeRel(root, absCandidate);
    return isSecretLikePath(relCandidate) ? null : relCandidate;
  }
  return null;
}

async function harvestRelativeImports(root: string, relPath: string, rawText: string): Promise<string[]> {
  const importedPaths: string[] = [];
  const dirBase = relPath.includes('/') ? relPath.slice(0, relPath.lastIndexOf('/')) : '.';
  for (const match of rawText.matchAll(/(?:from|import)\s+['"](\.[^'"]+)['"]/g)) {
    if (importedPaths.length >= 24 || !match[1]) break;
    const resolved = await resolveRelativeImportPath(root, dirBase, match[1]);
    if (resolved) importedPaths.push(resolved);
  }
  return importedPaths;
}

@Injectable()
export class FilesystemExplorationPack implements ExplorationPack {
  readonly id = 'filesystem';
  readonly domain = 'filesystem' as const;
  readonly description = 'Read-only directory tree navigation, category filtering, and bounded file inspection.';

  constructor(private readonly fileValidator: FileValidationService) {}

  isAvailable(ctx: ExplorationRuntimeContext): boolean {
    return Boolean(ctx.workspaceRoot?.trim());
  }

  async bootstrapCatalogs(ctx: ExplorationRuntimeContext) {
    const root = ctx.workspaceRoot;
    if (!root) return {};
    const scanned = await listDirBounded(root, '.', 2, this.fileValidator);
    const dirOptions: ExplorationOptionItem[] = scanned.dirs
      .filter((d) => d.rel !== '.')
      .map((d) => ({ key: `dir:${d.rel}`, value: d.rel, label: `${d.rel}/ (${d.childCount} entries${d.exts.length ? `, ${d.exts.join(' ')}` : ''})` }));
    const rootFileOptions: ExplorationOptionItem[] = scanned.files
      .slice(0, 120)
      .map((f) => ({ key: `path:${f.rel}`, value: f.rel, label: `${f.rel} (${f.size}B)` }));

    return {
      catalogs: { fs_root_dirs: dirOptions, fs_root_files: rootFileOptions },
      entities: { dir: scanned.dirs.map((d) => d.rel), path: scanned.files.map((f) => f.rel) },
      summary: `dirs:${scanned.dirs.length},files:${scanned.files.length}`,
    };
  }

  private async readBoundedFileSlice(root: string, relPath: string, sliceMode: string) {
    if (isSecretLikePath(relPath)) throw new Error(`Access to secret file "${relPath}" is blocked`);
    const absPath = await this.fileValidator.validatePath(resolve(root, relPath), root);
    const info = await stat(absPath);
    if (info.size > MAX_READ_BYTES * 8) {
      return {
        summary: `File ${relPath} is large (${info.size}B); reading head chunk only`,
        excerpt: '(binary or oversized file skipped)',
        citations: [{ kind: 'file' as const, ref: relPath }],
      };
    }
    const rawText = await readFile(absPath, 'utf8');
    const allLines = rawText.split('\n');
    const { startIdx, endIdx } = computeLineWindow(allLines.length, sliceMode);
    const numbered = allLines
      .slice(startIdx, endIdx)
      .map((line, idx) => `${startIdx + idx + 1}: ${line}`)
      .join('\n');
    const importedPaths = await harvestRelativeImports(root, relPath, rawText);
    return {
      summary: `Read ${relPath} lines ${startIdx + 1}-${endIdx} of ${allLines.length}`,
      excerpt: numbered.slice(0, 12_000),
      citations: [{ kind: 'file' as const, ref: relPath, startLine: startIdx + 1, endLine: endIdx }],
      harvestedEntities: importedPaths.length > 0 ? { path: importedPaths } : undefined,
    };
  }

  getTools(): readonly ExplorationToolDefinition[] {
    return [
      {
        id: 'fs_expand_dirs',
        pack: this.id,
        domain: this.domain,
        role: 'probe',
        readOnly: true,
        description: 'Open and list subdirectories and files inside a repository folder.',
        parameters: [
          {
            name: 'dir',
            prompt: 'Select the most promising workspace directory(ies) to expand next.',
            required: true,
            source: { kind: 'entity_pool', entityKinds: ['dir'], includeCatalogKeys: ['fs_root_dirs'] },
            beam: { maxFanOut: 4, minProbability: 0.14 },
          },
          {
            name: 'depth',
            prompt: 'Choose how many directory levels deep to scan.',
            required: true,
            source: {
              kind: 'discrete_buckets',
              buckets: [
                { label: 'Depth 1 (immediate children only)', value: 1 },
                { label: 'Depth 2 (two levels deep)', value: 2 },
                { label: 'Depth 3 (subtree scan)', value: 3 },
              ],
            },
          },
        ],
        canonicalizeArgs: (args) =>
          canonicalizeExplorationArgs(args, {
            orderedKeys: ['dir', 'depth'],
            ignoreForSemanticKey: ['depth'],
            schemaProperties: { depth: { type: 'integer', minimum: 1, maximum: 3 } },
            normalizeValues: { dir: normalizeRelativePathArg },
          }),
        execute: async (args, ctx) => {
          const relDir = String(args.dir ?? '.');
          const depth = Math.min(3, Math.max(1, Number(args.depth ?? 2)));
          const scanned = await listDirBounded(ctx.workspaceRoot ?? '', relDir, depth, this.fileValidator);
          const dirList = scanned.dirs.filter((d) => d.rel !== relDir);
          const lines = [
            ...dirList.slice(0, 60).map((d) => `DIR  ${d.rel}/ (${d.childCount} entries)`),
            ...scanned.files.slice(0, 80).map((f) => `FILE ${f.rel} (${f.size}B)`),
          ];
          return {
            summary: `Expanded ${relDir}/ (depth ${depth}): ${dirList.length} subdir(s), ${scanned.files.length} file(s)`,
            excerpt: lines.join('\n') || '(empty directory)',
            citations: [{ kind: 'file', ref: relDir }],
            harvestedEntities: { dir: dirList.map((d) => d.rel), path: scanned.files.map((f) => f.rel) },
          };
        },
      },
      {
        id: 'fs_filter_paths',
        pack: this.id,
        domain: this.domain,
        role: 'probe',
        readOnly: true,
        description: 'Filter local repository files by coarse file group (source, configs, tests, docs).',
        parameters: [
          {
            name: 'category',
            prompt: 'Select the file category to list.',
            required: true,
            source: {
              kind: 'static_enum',
              options: [
                { key: 'source', value: 'source', label: 'source — application source code files' },
                { key: 'services', value: 'services', label: 'services — services, adapters, engines, use-cases, providers' },
                { key: 'routers', value: 'routers', label: 'routers — routers, controllers, HTTP/tRPC endpoints' },
                { key: 'schemas', value: 'schemas', label: 'schemas — schemas, DTOs, types, entities, contracts, migrations' },
                { key: 'tests', value: 'tests', label: 'tests — unit, integration, and e2e test files' },
                { key: 'configs', value: 'configs', label: 'configs — JSON/YAML/TOML/package/build configuration files' },
                { key: 'docs', value: 'docs', label: 'docs — Markdown and text documentation' },
              ],
            },
          },
          {
            name: 'dir',
            prompt: 'Optionally restrict the category search to a specific directory.',
            required: false,
            source: { kind: 'entity_pool', entityKinds: ['dir'], includeCatalogKeys: ['fs_root_dirs'] },
            allowSkipOption: { description: 'Search from workspace root.' },
          },
        ],
        canonicalizeArgs: (args) => canonicalizeExplorationArgs(args, { orderedKeys: ['category', 'dir'], normalizeValues: { dir: normalizeRelativePathArg } }),
        execute: async (args, ctx) => {
          const category = String(args.category ?? 'source');
          const relDir = typeof args.dir === 'string' && args.dir.trim() ? args.dir.trim() : '.';
          const matches = await walkMatchingPaths(
            ctx.workspaceRoot ?? '',
            relDir,
            CATEGORY_MATCHERS[category] ?? CATEGORY_MATCHERS.source,
            this.fileValidator,
            120,
          );
          return {
            summary: `Found ${matches.length} "${category}" file(s) under ${relDir}/`,
            excerpt: matches.slice(0, 80).join('\n') || '(no matching files)',
            citations: matches.slice(0, 10).map((ref) => ({ kind: 'file', ref })),
            harvestedEntities: { path: matches },
          };
        },
      },
      {
        id: 'fs_read_files',
        pack: this.id,
        domain: this.domain,
        role: 'inspect',
        readOnly: true,
        description: 'Read source code lines from a specific local file.',
        parameters: [
          {
            name: 'path',
            prompt: 'Select the most relevant file(s) to read next.',
            required: true,
            source: { kind: 'entity_pool', entityKinds: ['path'], includeCatalogKeys: ['fs_root_files'] },
            beam: { maxFanOut: 3, minProbability: 0.15 },
          },
          {
            name: 'slice',
            prompt: 'Choose which portion of the file to read.',
            required: true,
            source: {
              kind: 'static_enum',
              options: [
                { key: 'head_120', value: 'head_120', label: 'First 120 lines (imports, exports, top definitions)' },
                { key: 'mid_120', value: 'mid_120', label: 'Middle 120 lines (core implementation body)' },
                { key: 'tail_120', value: 'tail_120', label: 'Last 120 lines (bottom helpers and exports)' },
                { key: 'full_300', value: 'full_300', label: 'Up to first 300 lines (comprehensive read)' },
              ],
            },
          },
        ],
        canonicalizeArgs: (args) => canonicalizeExplorationArgs(args, { orderedKeys: ['path', 'slice'], normalizeValues: { path: normalizeRelativePathArg } }),
        execute: async (args, ctx) => this.readBoundedFileSlice(ctx.workspaceRoot ?? '', String(args.path ?? ''), String(args.slice ?? 'head_120')),
      },
    ];
  }
}
