import { access, lstat, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { Injectable } from '@nestjs/common';
import type { HarnessLockV1, HarnessManifestV2, WorkspaceManifestV1 } from '@/server/shared/schemas/harness-git.schema';
import { HARNESS_DIRECTORY_NAME } from '@/server/shared/schemas/harness-git.schema';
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

@Injectable()
export class HarnessFilesystemStore {
  constructor(
    private readonly parser: HarnessManifestParser,
    private readonly security: HarnessSecurityService,
  ) {}

  root(projectRoot: string): string {
    return join(resolve(projectRoot), HARNESS_DIRECTORY_NAME);
  }

  async isConfigured(projectRoot: string): Promise<boolean> {
    try {
      await access(join(this.root(projectRoot), 'manifest.yaml'));
      return true;
    } catch {
      return false;
    }
  }

  async initialize(projectRoot: string, manifest: HarnessManifestV2, workspace: WorkspaceManifestV1): Promise<void> {
    const root = this.root(projectRoot);
    await mkdir(root, { recursive: true });
    const stats = await lstat(root);
    if (stats.isSymbolicLink()) throw new Error('The .lilka root cannot be a symbolic link');
    await Promise.all([
      ...HARNESS_RESOURCE_DIRECTORIES.map((name) => mkdir(join(root, 'resources', name), { recursive: true })),
      ...HARNESS_EVENT_DIRECTORIES.map((name) => mkdir(join(root, 'events', name), { recursive: true })),
      mkdir(join(root, '.runtime'), { recursive: true }),
    ]);
    await this.writeManifest(projectRoot, manifest);
    await this.writeWorkspace(projectRoot, workspace);
    await this.writeText(projectRoot, '.gitignore', '.runtime/\n*.tmp\n');
  }

  readManifest(projectRoot: string): Promise<HarnessManifestV2> {
    return this.readParsed(projectRoot, 'manifest.yaml', (source) => this.parser.parseManifest(source));
  }

  readWorkspace(projectRoot: string): Promise<WorkspaceManifestV1> {
    return this.readParsed(projectRoot, 'workspace.yaml', (source) => this.parser.parseWorkspace(source));
  }

  async readLock(projectRoot: string): Promise<HarnessLockV1 | null> {
    try {
      return await this.readParsed(projectRoot, 'lock.yaml', (source) => this.parser.parseLock(source));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  writeManifest(projectRoot: string, value: HarnessManifestV2): Promise<void> {
    return this.writeText(projectRoot, 'manifest.yaml', this.parser.stringify(value));
  }

  writeWorkspace(projectRoot: string, value: WorkspaceManifestV1): Promise<void> {
    return this.writeText(projectRoot, 'workspace.yaml', this.parser.stringify(value));
  }

  writeLock(projectRoot: string, value: HarnessLockV1): Promise<void> {
    return this.writeText(projectRoot, 'lock.yaml', this.parser.stringify(value));
  }

  async writeResource(projectRoot: string, relativePath: string, value: unknown): Promise<void> {
    if (!relativePath.startsWith('resources/')) throw new Error(`Resource path must be under resources/: ${relativePath}`);
    this.security.assertSafeDocument(value, relativePath);
    await this.writeText(projectRoot, relativePath, this.parser.stringifyUnknown(value));
  }

  async writeSource(projectRoot: string, relativePath: string, source: string): Promise<void> {
    if (!/^resources\/tools\/[A-Za-z0-9._-]+\/src\/[A-Za-z0-9._/-]+\.(?:ts|tsx|py)$/.test(relativePath) || relativePath.split('/').includes('..'))
      throw new Error(`Unsafe custom tool source path: ${relativePath}`);
    if (/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}/.test(source))
      throw new Error(`Potential secret in custom tool source: ${relativePath}`);
    await this.writeText(projectRoot, relativePath, source);
  }

  async writeJson(projectRoot: string, relativePath: string, value: unknown, options?: { immutable?: boolean }): Promise<void> {
    this.security.assertSafeDocument(value, relativePath);
    await this.writeText(projectRoot, relativePath, `${JSON.stringify(value, null, 2)}\n`, options);
  }

  async readText(projectRoot: string, relativePath: string): Promise<string> {
    const root = this.root(projectRoot);
    const target = this.security.safeJoin(root, relativePath);
    await this.security.assertNoSymlinkEscape(root, target);
    return readFile(target, 'utf8');
  }

  async readResource(projectRoot: string, relativePath: string): Promise<unknown> {
    return this.parser.parseUnknown(await this.readText(projectRoot, relativePath), relativePath);
  }

  async listResourceFiles(projectRoot: string): Promise<string[]> {
    const root = this.root(projectRoot);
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

  async listToolSourceFiles(projectRoot: string): Promise<string[]> {
    const root = this.root(projectRoot);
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

  async listEventFiles(projectRoot: string): Promise<string[]> {
    const root = this.root(projectRoot);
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

  private async readParsed<T>(projectRoot: string, path: string, parse: (source: string) => T): Promise<T> {
    return parse(await this.readText(projectRoot, path));
  }

  private async writeText(projectRoot: string, relativePath: string, content: string, options?: { immutable?: boolean }): Promise<void> {
    const root = this.root(projectRoot);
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
