import { access, lstat, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { Injectable } from '@nestjs/common';
import type { HarnessLockV1, HarnessManifestV2, WorkspaceManifestV1 } from '@/server/shared/schemas/harness-git.schema';
import { HarnessManifestParser } from './harness-manifest-parser.service';
import { HarnessSecurityService } from './harness-security.service';

export const HARNESS_RESOURCE_DIRECTORIES = [
  'providers',
  'models',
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
] as const;
export const HARNESS_EVENT_DIRECTORIES = ['conversations', 'tasks', 'traces', 'improvements'] as const;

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
      await access(join(this.root(harnessRoot), 'manifest.yaml'));
      return true;
    } catch {
      return false;
    }
  }

  async initialize(harnessRoot: string, manifest: HarnessManifestV2, workspace: WorkspaceManifestV1): Promise<void> {
    const root = this.root(harnessRoot);
    await mkdir(root, { recursive: true });
    const stats = await lstat(root);
    if (stats.isSymbolicLink()) throw new Error('The harness root cannot be a symbolic link');
    await Promise.all([
      ...HARNESS_RESOURCE_DIRECTORIES.map((name) => mkdir(join(root, 'resources', name), { recursive: true })),
      ...HARNESS_EVENT_DIRECTORIES.map((name) => mkdir(join(root, 'events', name), { recursive: true })),
      mkdir(join(root, '.runtime'), { recursive: true }),
    ]);
    await this.writeManifest(harnessRoot, manifest);
    await this.writeWorkspace(harnessRoot, workspace);
    await this.writeText(harnessRoot, '.gitignore', '.runtime/\n*.tmp\n');
  }

  readManifest(harnessRoot: string): Promise<HarnessManifestV2> {
    return this.readParsed(harnessRoot, 'manifest.yaml', (source) => this.parser.parseManifest(source));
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

  async writeJson(harnessRoot: string, relativePath: string, value: unknown, options?: { immutable?: boolean }): Promise<void> {
    this.security.assertSafeDocument(value, relativePath);
    await this.writeText(harnessRoot, relativePath, `${JSON.stringify(value, null, 2)}\n`, options);
  }

  async readText(harnessRoot: string, relativePath: string): Promise<string> {
    const root = this.root(harnessRoot);
    const target = this.security.safeJoin(root, relativePath);
    await this.security.assertNoSymlinkEscape(root, target);
    return readFile(target, 'utf8');
  }

  async readResource(harnessRoot: string, relativePath: string): Promise<unknown> {
    return this.parser.parseUnknown(await this.readText(harnessRoot, relativePath), relativePath);
  }

  async listResourceFiles(harnessRoot: string): Promise<string[]> {
    const root = this.root(harnessRoot);
    const resourceRoot = join(root, 'resources');
    const files: string[] = [];
    const visit = async (directory: string): Promise<void> => {
      for (const entry of await readdir(directory, { withFileTypes: true }).catch(() => [])) {
        const absolute = join(directory, entry.name);
        const relativePath = absolute.slice(root.length + 1).replaceAll('\\', '/');
        if (entry.isSymbolicLink()) throw new Error(`Symbolic links are not accepted in harness resources: ${relativePath}`);
        if (entry.isDirectory()) await visit(absolute);
        else if (entry.isFile() && /\.(?:ya?ml|json)$/i.test(entry.name)) files.push(relativePath);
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
      for (const entry of await readdir(directory, { withFileTypes: true }).catch(() => [])) {
        const absolute = join(directory, entry.name);
        const relativePath = absolute.slice(root.length + 1).replaceAll('\\', '/');
        if (entry.isSymbolicLink()) throw new Error(`Symbolic links are not accepted in tool sources: ${relativePath}`);
        if (entry.isDirectory()) await visit(absolute);
        else if (entry.isFile() && /\.(?:ts|tsx|py)$/i.test(entry.name)) files.push(relativePath);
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
      for (const entry of await readdir(directory, { withFileTypes: true }).catch(() => [])) {
        const absolute = join(directory, entry.name);
        const relativePath = absolute.slice(root.length + 1).replaceAll('\\', '/');
        if (entry.isSymbolicLink()) throw new Error(`Symbolic links are not accepted in harness events: ${relativePath}`);
        if (entry.isDirectory()) await visit(absolute);
        else if (entry.isFile() && entry.name.endsWith('.json')) files.push(relativePath);
      }
    };
    await visit(eventRoot);
    return files.sort();
  }

  private async readParsed<T>(harnessRoot: string, path: string, parse: (source: string) => T): Promise<T> {
    return parse(await this.readText(harnessRoot, path));
  }

  private async writeText(harnessRoot: string, relativePath: string, content: string, options?: { immutable?: boolean }): Promise<void> {
    const root = this.root(harnessRoot);
    const target = this.security.safeJoin(root, relativePath);
    await mkdir(dirname(target), { recursive: true });
    await this.security.assertNoSymlinkEscape(root, target);
    if (options?.immutable) {
      try {
        const current = await readFile(target, 'utf8');
        if (current === content) return;
        throw new Error(`Immutable harness entry already exists with different content: ${relativePath}`);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
    }
    const temporary = `${target}.${process.pid}-${crypto.randomUUID()}.tmp`;
    try {
      await writeFile(temporary, content, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
      await rename(temporary, target);
    } finally {
      await rm(temporary, { force: true }).catch(() => undefined);
    }
  }
}
