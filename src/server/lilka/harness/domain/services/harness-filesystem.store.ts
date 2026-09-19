import { lstat } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { Injectable } from '@nestjs/common';
import type { HarnessLockV1, HarnessManifestV2, WorkspaceManifestV1 } from '@/server/shared/schemas/harness-git.schema';
import { HarnessManifestParser } from './harness-manifest-parser.service';
import { type HarnessDirectoryEntry, harnessFilesystemIo } from './harness-native-filesystem';
import { HarnessSecurityService } from './harness-security.service';

export const HARNESS_RESOURCE_DIRECTORIES = [
  'providers',
  'models',
  'acp-providers',
  'decision-models',
  'agents',
  'agencies',
  'skills',
  'commands',
  'mcps',
  'plugins',
  'triggers',
  'memories',
  'recordings',
  'tools',
  'tool-packs',
  'behaviors',
  'workspaces',
] as const;
export const HARNESS_EVENT_DIRECTORIES = ['conversations', 'tasks', 'task-comments', 'traces', 'improvements'] as const;

/**
 * Filesystem access for a single harness root. The harness root is the absolute
 * directory that holds `manifest.yaml`, `resources/` and `events/`. It is either
 * the embedded `<localFolderPath>/.lilka` folder or a dedicated external
 * repository — resolution is owned by `HarnessLocationResolver`, never here.
 */
@Injectable()
export class HarnessFilesystemStore {
  constructor(
    private readonly parser: HarnessManifestParser,
    private readonly security: HarnessSecurityService,
  ) {}

  root(harnessRoot: string): string {
    return resolve(harnessRoot);
  }

  async isConfigured(harnessRoot: string): Promise<boolean> {
    try {
      const root = this.root(harnessRoot);
      await this.security.assertNoSymlinkEscape(root, join(root, 'manifest.yaml'));
      await harnessFilesystemIo(root, 'manifest.yaml', 'read');
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
      throw error;
    }
  }

  async initialize(harnessRoot: string, manifest: HarnessManifestV2, workspace: WorkspaceManifestV1, options: { deferManifest?: boolean } = {}): Promise<void> {
    const root = this.root(harnessRoot);
    const previous = await lstat(root).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (previous?.isSymbolicLink()) throw new Error('The harness root cannot be a symbolic link');
    await harnessFilesystemIo(root, 'root', 'ensureRoot');
    const stats = await lstat(root);
    if (stats.isSymbolicLink()) throw new Error('The harness root cannot be a symbolic link');
    const directories = [
      ...HARNESS_RESOURCE_DIRECTORIES.map((name) => join(root, 'resources', name)),
      ...HARNESS_EVENT_DIRECTORIES.map((name) => join(root, 'events', name)),
      join(root, '.runtime'),
    ];
    await Promise.all(directories.map((directory) => this.security.assertNoSymlinkEscape(root, directory)));
    await Promise.all(directories.map((directory) => harnessFilesystemIo(root, relative(root, directory), 'mkdir')));
    await this.writeWorkspace(harnessRoot, workspace);
    await this.writeText(harnessRoot, '.gitignore', '.runtime/\n*.tmp\n');
    if (!options.deferManifest) await this.writeManifest(harnessRoot, manifest);
  }

  readManifest(harnessRoot: string): Promise<HarnessManifestV2> {
    return this.readParsed(harnessRoot, 'manifest.yaml', (source) => this.parser.parseManifest(source));
  }

  /** Only called for a persisted, explicitly requested initialization interrupted by process exit. */
  async recoverInterruptedWrites(harnessRoot: string): Promise<void> {
    const root = this.root(harnessRoot);
    const rootStats = await lstat(root).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (!rootStats) return;
    const visit = async (directory: string, nested: boolean): Promise<void> => {
      await this.security.assertNoSymlinkEscape(root, directory);
      const entries = await this.readDirectory(root, directory, true).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return [];
        throw error;
      });
      for (const entry of entries) {
        const target = join(directory, entry.name);
        if (entry.directory && (nested || ['resources', 'events'].includes(entry.name))) {
          await visit(target, true);
        } else if (entry.file) {
          const match = entry.name.match(/\.([1-9]\d*)-[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}\.tmp$/i);
          if (!match) continue;
          let alive = true;
          try {
            process.kill(Number(match[1]), 0);
          } catch (error) {
            alive = (error as NodeJS.ErrnoException).code !== 'ESRCH';
          }
          if (alive) continue;
          await this.security.assertNoSymlinkEscape(root, target);
          await harnessFilesystemIo(root, relative(root, target), 'remove');
        }
      }
    };
    await visit(root, false);
  }

  readWorkspace(harnessRoot: string): Promise<WorkspaceManifestV1> {
    return this.readParsed(harnessRoot, 'workspace.yaml', (source) => this.parser.parseWorkspace(source));
  }

  async readLock(harnessRoot: string): Promise<HarnessLockV1 | null> {
    try {
      return await this.readParsed(harnessRoot, 'lock.yaml', (source) => this.parser.parseLock(source));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  writeManifest(harnessRoot: string, value: HarnessManifestV2): Promise<void> {
    return this.writeText(harnessRoot, 'manifest.yaml', this.parser.stringify(value));
  }

  writeWorkspace(harnessRoot: string, value: WorkspaceManifestV1): Promise<void> {
    return this.writeText(harnessRoot, 'workspace.yaml', this.parser.stringify(value));
  }

  writeLock(harnessRoot: string, value: HarnessLockV1): Promise<void> {
    return this.writeText(harnessRoot, 'lock.yaml', this.parser.stringify(value));
  }

  async writeResource(harnessRoot: string, relativePath: string, value: unknown): Promise<void> {
    if (!relativePath.startsWith('resources/')) throw new Error(`Resource path must be under resources/: ${relativePath}`);
    this.security.assertSafeDocument(value, relativePath);
    await this.writeText(harnessRoot, relativePath, this.parser.stringifyUnknown(value));
  }

  async writeSource(harnessRoot: string, relativePath: string, source: string): Promise<void> {
    if (!/^resources\/tools\/[A-Za-z0-9._-]+\/src\/[A-Za-z0-9._/-]+\.(?:ts|tsx|py)$/.test(relativePath) || relativePath.split('/').includes('..'))
      throw new Error(`Unsafe custom tool source path: ${relativePath}`);
    if (/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}/.test(source))
      throw new Error(`Potential secret in custom tool source: ${relativePath}`);
    await this.writeText(harnessRoot, relativePath, source);
  }

  async removeProjectedResource(harnessRoot: string, relativePath: string): Promise<void> {
    if (!relativePath.startsWith('resources/')) throw new Error(`Resource path must be under resources/: ${relativePath}`);
    const root = this.root(harnessRoot);
    const target = this.security.safeJoin(root, relativePath);
    await this.security.assertNoSymlinkEscape(root, target);
    await harnessFilesystemIo(root, relative(root, target), 'remove');
  }

  async writeJson(harnessRoot: string, relativePath: string, value: unknown, options?: { immutable?: boolean }): Promise<void> {
    this.security.assertSafeDocument(value, relativePath);
    await this.writeText(harnessRoot, relativePath, `${JSON.stringify(value, null, 2)}\n`, options);
  }

  async readText(harnessRoot: string, relativePath: string): Promise<string> {
    const root = this.root(harnessRoot);
    const target = this.security.safeJoin(root, relativePath);
    await this.security.assertNoSymlinkEscape(root, target);
    return harnessFilesystemIo(root, relativePath, 'read');
  }

  async readResource(harnessRoot: string, relativePath: string): Promise<unknown> {
    return this.parser.parseUnknown(await this.readText(harnessRoot, relativePath), relativePath);
  }

  /**
   * Value as it will read back after being written: the write→read round-trip.
   * Digesting this (instead of the raw in-memory value) keeps projection digests
   * stable against any YAML serialization asymmetry.
   */
  canonicalizeResource(value: unknown, relativePath = 'resource'): unknown {
    return this.parser.canonicalizeUnknown(value, relativePath);
  }

  async listResourceFiles(harnessRoot: string): Promise<string[]> {
    const root = this.root(harnessRoot);
    const resourceRoot = join(root, 'resources');
    const files: string[] = [];
    const visit = async (directory: string): Promise<void> => {
      await this.security.assertNoSymlinkEscape(root, directory);
      for (const entry of await this.readDirectory(root, directory).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return [];
        throw error;
      })) {
        const absolute = join(directory, entry.name);
        const relativePath = absolute.slice(root.length + 1).replaceAll('\\', '/');
        if (entry.directory) await visit(absolute);
        else if (entry.file && /\.(?:ya?ml|json)$/i.test(entry.name)) files.push(relativePath);
      }
    };
    await visit(resourceRoot);
    return files.sort();
  }

  async listToolSourceFiles(harnessRoot: string): Promise<string[]> {
    const root = this.root(harnessRoot);
    const sourceRoot = join(root, 'resources', 'tools');
    const files: string[] = [];
    const visit = async (directory: string): Promise<void> => {
      await this.security.assertNoSymlinkEscape(root, directory);
      for (const entry of await this.readDirectory(root, directory).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return [];
        throw error;
      })) {
        const absolute = join(directory, entry.name);
        const relativePath = absolute.slice(root.length + 1).replaceAll('\\', '/');
        if (entry.directory) await visit(absolute);
        else if (entry.file && /\.(?:ts|tsx|py)$/i.test(entry.name)) files.push(relativePath);
      }
    };
    await visit(sourceRoot);
    return files.sort();
  }

  async listEventFiles(harnessRoot: string): Promise<string[]> {
    const root = this.root(harnessRoot);
    const eventRoot = join(root, 'events');
    const files: string[] = [];
    const visit = async (directory: string): Promise<void> => {
      await this.security.assertNoSymlinkEscape(root, directory);
      for (const entry of await this.readDirectory(root, directory).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return [];
        throw error;
      })) {
        const absolute = join(directory, entry.name);
        const relativePath = absolute.slice(root.length + 1).replaceAll('\\', '/');
        if (entry.directory) await visit(absolute);
        else if (entry.file && entry.name.endsWith('.json')) files.push(relativePath);
      }
    };
    await visit(eventRoot);
    return files.sort();
  }

  private async readParsed<T>(harnessRoot: string, path: string, parse: (source: string) => T): Promise<T> {
    return parse(await this.readText(harnessRoot, path));
  }

  private async readDirectory(root: string, directory: string, preserveSymlinks = false): Promise<HarnessDirectoryEntry[]> {
    const entries = await harnessFilesystemIo<HarnessDirectoryEntry[]>(root, relative(root, directory), 'list');
    if (!preserveSymlinks && entries.some((entry) => entry.symbolic)) throw new Error(`Harness symlink is not accepted: ${directory}`);
    return entries;
  }

  private async writeText(harnessRoot: string, relativePath: string, content: string, options?: { immutable?: boolean }): Promise<void> {
    const root = this.root(harnessRoot);
    const target = this.security.safeJoin(root, relativePath);
    await this.security.assertNoSymlinkEscape(root, target);
    const parent = relative(root, dirname(target));
    if (parent) await harnessFilesystemIo(root, parent, 'mkdir');
    await this.security.assertNoSymlinkEscape(root, target);
    await harnessFilesystemIo(root, relativePath, 'write', content, options?.immutable);
  }
}
