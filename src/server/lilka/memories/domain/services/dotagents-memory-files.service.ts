import { appendFile, lstat, mkdir, readdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { BadRequestException, Injectable } from '@nestjs/common';
import {
  DEFAULT_MEMORY_POLICY_CONFIG,
  formatFactLine,
  parseConsolidatedUntil,
  serializeMemoryPolicyConfig,
  withConsolidatedUntil,
} from '@/server/shared/dotagents/dotagents-memory.schema';
import { migrateDotAgentsPluralDirs } from '@/server/shared/dotagents/dotagents-plural-migration';
import { DOTAGENTS_LAYOUT, toDotAgentsSlug } from '@/server/shared/dotagents/dotagents-slug';
import { DotAgentsFileMutex } from './dotagents-file-mutex';

export function dateStamp(now: Date): string {
  return now.toISOString().slice(0, 10);
}

export function timeStamp(now: Date): string {
  return now.toISOString().slice(11, 19);
}

/** First name of the user, slugged for a portable fact filename. */
export function firstUserName(raw?: string | null): string {
  const first = (raw ?? '').trim().split(/\s+/)[0] ?? '';
  return toDotAgentsSlug(first, 32, '');
}

export function factFileName(now: Date, userName?: string | null): string {
  const user = firstUserName(userName);
  return `${dateStamp(now)}${user ? `-${user}` : ''}.md`;
}

export interface MemoryDirectoryEntry {
  kind: 'directory' | 'file';
  name: string;
  relativePath: string;
  sizeBytes?: number;
  updatedAt?: string;
  children?: MemoryDirectoryEntry[];
}

export function memoryRoot(scopeRoot: string): string {
  return join(scopeRoot, DOTAGENTS_LAYOUT.memoryDir);
}

/**
 * FIFO rotation of history entries. Entries are `## ` blocks; when the file is
 * over the byte ceiling the oldest blocks are dropped until it fits.
 */
export function rotateHistory(source: string, maxBytes: number, entry: string): string {
  const normalizedEntry = entry.trim();
  const blocks = source
    .split(/\n(?=## )/g)
    .map((block) => block.trim())
    .filter(Boolean);
  if (normalizedEntry) blocks.push(normalizedEntry);
  let result = blocks.join('\n\n');
  while (blocks.length > 1 && Buffer.byteLength(`${result}\n`, 'utf8') > maxBytes) {
    blocks.shift();
    result = blocks.join('\n\n');
  }
  if (Buffer.byteLength(`${result}\n`, 'utf8') > maxBytes) {
    const raw = `${result}\n`;
    const truncated = Buffer.from(raw, 'utf8').subarray(0, maxBytes).toString('utf8');
    return `${truncated.replace(/\s*$/, '')}\n`;
  }
  return `${result}\n`;
}

@Injectable()
export class DotAgentsMemoryFilesService {
  constructor(private readonly mutex: DotAgentsFileMutex) {}

  async ensureLayout(scopeRoot: string): Promise<string> {
    await migrateDotAgentsPluralDirs(scopeRoot);
    const root = memoryRoot(scopeRoot);
    await Promise.all([
      mkdir(join(root, DOTAGENTS_LAYOUT.factsDir), { recursive: true }),
      mkdir(join(root, DOTAGENTS_LAYOUT.domainsDir), { recursive: true }),
      mkdir(join(root, DOTAGENTS_LAYOUT.chroniclesConsolidatedDir), { recursive: true }),
      mkdir(join(root, DOTAGENTS_LAYOUT.workDir), { recursive: true }),
      mkdir(join(scopeRoot, 'hooks'), { recursive: true }),
    ]);
    await writeFile(join(scopeRoot, DOTAGENTS_LAYOUT.memoryConfigFile), serializeMemoryPolicyConfig(DEFAULT_MEMORY_POLICY_CONFIG), {
      encoding: 'utf8',
      flag: 'wx',
    }).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'EEXIST') throw error;
    });
    return root;
  }

  async appendFact(input: { scopeRoot: string; text: string; userName?: string | null; now?: Date }): Promise<{ path: string; line: string }> {
    await migrateDotAgentsPluralDirs(input.scopeRoot);
    const now = input.now ?? new Date();
    const path = join(memoryRoot(input.scopeRoot), DOTAGENTS_LAYOUT.factsDir, factFileName(now, input.userName));
    const line = formatFactLine(timeStamp(now), input.text);
    return this.mutex.runExclusive(path, async () => {
      await mkdir(join(path, '..'), { recursive: true });
      await appendFile(path, `${line}\n`, 'utf8');
      return { path, line };
    });
  }

  async readFacts(scopeRoot: string, fileName: string): Promise<string> {
    await migrateDotAgentsPluralDirs(scopeRoot);
    return readFile(join(memoryRoot(scopeRoot), DOTAGENTS_LAYOUT.factsDir, fileName), 'utf8').catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return '';
      throw error;
    });
  }

  async listFactFiles(scopeRoot: string): Promise<string[]> {
    await migrateDotAgentsPluralDirs(scopeRoot);
    const entries = await readdir(join(memoryRoot(scopeRoot), DOTAGENTS_LAYOUT.factsDir)).catch(() => []);
    return entries.filter((entry) => entry.endsWith('.md')).sort();
  }

  async readConsolidatedUntil(scopeRoot: string, fileName: string): Promise<string | null> {
    return parseConsolidatedUntil(await this.readFacts(scopeRoot, fileName));
  }

  async writeConsolidatedUntil(scopeRoot: string, fileName: string, time: string): Promise<void> {
    await migrateDotAgentsPluralDirs(scopeRoot);
    const path = join(memoryRoot(scopeRoot), DOTAGENTS_LAYOUT.factsDir, fileName);
    await this.mutex.runExclusive(path, async () => {
      const source = await readFile(path, 'utf8').catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return '';
        throw error;
      });
      await writeFile(path, withConsolidatedUntil(source, time), 'utf8');
    });
  }

  async listDomains(scopeRoot: string): Promise<{ slug: string; hasOverview: boolean }[]> {
    await migrateDotAgentsPluralDirs(scopeRoot);
    const root = join(memoryRoot(scopeRoot), DOTAGENTS_LAYOUT.domainsDir);
    const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
    const domains: { slug: string; hasOverview: boolean }[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      const hasOverview = await readFile(join(root, entry.name, 'overview.md'), 'utf8')
        .then(() => true)
        .catch(() => false);
      domains.push({ slug: entry.name, hasOverview });
    }
    return domains.sort((a, b) => a.slug.localeCompare(b.slug));
  }

  async updateWorkHistory(scopeRoot: string, maxBytes: number, entry: string): Promise<{ path: string; bytes: number }> {
    await migrateDotAgentsPluralDirs(scopeRoot);
    const path = join(scopeRoot, DOTAGENTS_LAYOUT.memoryWorkHistoryFile);
    return this.mutex.runExclusive(path, async () => {
      const source = await readFile(path, 'utf8').catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return '';
        throw error;
      });
      const next = rotateHistory(source, maxBytes, entry);
      await mkdir(join(path, '..'), { recursive: true });
      await writeFile(path, next, 'utf8');
      return { path, bytes: Buffer.byteLength(next, 'utf8') };
    });
  }

  async readWorkArtifacts(scopeRoot: string, slug: string): Promise<{ investigation: boolean; direction: boolean; tasks: boolean }> {
    await migrateDotAgentsPluralDirs(scopeRoot);
    const directory = join(scopeRoot, DOTAGENTS_LAYOUT.memoryWorkDir, slug);
    const exists = (name: string) =>
      readFile(join(directory, name), 'utf8')
        .then((content) => content.trim().length > 0)
        .catch(() => false);
    return {
      investigation: await exists('investigation.md'),
      direction: await exists('direction.md'),
      tasks: await exists('tasks.md'),
    };
  }

  /**
   * Lists the exact directory/file hierarchy inside `{scopeRoot}/memories/`
   * without creating synthetic folders or virtual entries.
   */
  async listDirectoryTree(scopeRoot: string): Promise<{ root: string; entries: MemoryDirectoryEntry[] }> {
    await migrateDotAgentsPluralDirs(scopeRoot);
    const root = resolve(memoryRoot(scopeRoot));
    const exists = await stat(root)
      .then((info) => info.isDirectory())
      .catch(() => false);
    if (!exists) {
      return { root, entries: [] };
    }
    const canonicalRoot = await realpath(root).catch(() => root);
    const entries = await this.scanDirectory(canonicalRoot, canonicalRoot, 0);
    return { root, entries };
  }

  async readMemoryFile(
    scopeRoot: string,
    relativePath: string,
  ): Promise<{ relativePath: string; content: string; sizeBytes: number; updatedAt: string } | null> {
    const { absolutePath, normalized } = await this.resolveSafeMemoryPath(scopeRoot, relativePath);
    const info = await lstat(absolutePath).catch(() => null);
    if (!info || !info.isFile()) return null;
    const content = await readFile(absolutePath, 'utf8');
    return {
      relativePath: normalized,
      content,
      sizeBytes: info.size,
      updatedAt: info.mtime.toISOString(),
    };
  }

  async writeMemoryFile(scopeRoot: string, relativePath: string, content: string): Promise<{ relativePath: string; sizeBytes: number; updatedAt: string }> {
    const { absolutePath, normalized } = await this.resolveSafeMemoryPath(scopeRoot, relativePath);
    return this.mutex.runExclusive(absolutePath, async () => {
      await mkdir(dirname(absolutePath), { recursive: true });
      await writeFile(absolutePath, content, 'utf8');
      const info = await stat(absolutePath);
      return {
        relativePath: normalized,
        sizeBytes: info.size,
        updatedAt: info.mtime.toISOString(),
      };
    });
  }

  async createMemoryDirectory(scopeRoot: string, relativePath: string): Promise<{ relativePath: string }> {
    const { absolutePath, normalized } = await this.resolveSafeMemoryPath(scopeRoot, relativePath);
    await mkdir(absolutePath, { recursive: true });
    return { relativePath: normalized };
  }

  async deleteMemoryEntry(scopeRoot: string, relativePath: string): Promise<{ deleted: boolean }> {
    const { absolutePath } = await this.resolveSafeMemoryPath(scopeRoot, relativePath);
    const info = await lstat(absolutePath).catch(() => null);
    if (!info) return { deleted: false };
    await rm(absolutePath, { recursive: true, force: false });
    return { deleted: true };
  }

  private async resolveSafeMemoryPath(scopeRoot: string, rawPath: string): Promise<{ absolutePath: string; normalized: string }> {
    await migrateDotAgentsPluralDirs(scopeRoot);
    const trimmed = rawPath
      .trim()
      .replaceAll('\\', '/')
      .replace(/^\/+|\/+$/g, '');
    if (!trimmed || trimmed.includes('\0')) {
      throw new BadRequestException('Invalid memory path');
    }
    const segments = trimmed.split('/');
    if (segments.some((segment) => !segment || segment === '.' || segment === '..')) {
      throw new BadRequestException('Memory path must stay within .agents/memories');
    }
    const base = resolve(memoryRoot(scopeRoot));
    const candidate = resolve(base, ...segments);
    const rel = relative(base, candidate);
    if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
      throw new BadRequestException('Memory path escapes .agents/memories');
    }
    // Check existing ancestors/targets inside .agents/memories for symlink escape
    // (resolving canonical base via nearest existing ancestor handles macOS /var -> /private/var).
    const canonicalizePath = async (targetPath: string): Promise<string> => {
      let current = resolve(targetPath);
      while (true) {
        const resolved = await realpath(current).catch(() => null);
        if (resolved) {
          const suffix = relative(current, targetPath);
          return suffix ? resolve(resolved, suffix) : resolved;
        }
        const parent = dirname(current);
        if (parent === current) return targetPath;
        current = parent;
      }
    };
    const baseCanonical = await canonicalizePath(base);
    let checkPath = candidate;
    while (checkPath !== base && checkPath.startsWith(`${base}${sep}`)) {
      const resolvedCheck = await realpath(checkPath).catch(() => null);
      if (resolvedCheck) {
        if (resolvedCheck !== baseCanonical && !resolvedCheck.startsWith(`${baseCanonical}${sep}`)) {
          throw new BadRequestException('Memory symlink escapes .agents/memories');
        }
        break;
      }
      const parent = dirname(checkPath);
      if (parent === checkPath) break;
      checkPath = parent;
    }
    return { absolutePath: candidate, normalized: segments.join('/') };
  }

  private async scanDirectory(canonicalRoot: string, directory: string, depth: number): Promise<MemoryDirectoryEntry[]> {
    if (depth > 12) return [];
    const rawEntries = await readdir(directory, { withFileTypes: true }).catch(() => []);
    const directories: MemoryDirectoryEntry[] = [];
    const files: MemoryDirectoryEntry[] = [];

    for (const entry of rawEntries) {
      if (entry.name.startsWith('.')) continue;
      const fullPath = join(directory, entry.name);
      const resolvedPath = await realpath(fullPath).catch(() => null);
      if (!resolvedPath || (resolvedPath !== canonicalRoot && !resolvedPath.startsWith(`${canonicalRoot}${sep}`))) {
        continue;
      }
      const relativePath = relative(canonicalRoot, fullPath).split(sep).join('/');
      if (entry.isDirectory()) {
        const children = await this.scanDirectory(canonicalRoot, fullPath, depth + 1);
        directories.push({
          kind: 'directory',
          name: entry.name,
          relativePath,
          children,
        });
      } else if (entry.isFile()) {
        const info = await stat(fullPath).catch(() => null);
        files.push({
          kind: 'file',
          name: entry.name,
          relativePath,
          sizeBytes: info?.size ?? 0,
          updatedAt: info?.mtime.toISOString(),
        });
      }
    }

    directories.sort((a, b) => a.name.localeCompare(b.name));
    files.sort((a, b) => a.name.localeCompare(b.name));
    return [...directories, ...files];
  }
}
