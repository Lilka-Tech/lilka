import { lstatSync, realpathSync } from 'node:fs';
import { realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, relative, resolve } from 'node:path';
import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { resolveDotAgentsUserRoot } from '@/server/shared/helpers/dotagents-home.helper';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import { readWorkspaceBundleRoots } from '@/server/shared/helpers/workspace-bundle.helper';

export interface FormattableDirEntry {
  name: string;
  isDirectory: boolean;
  size: number;
  updatedAt: Date;
  createdAt: Date;
  mode: number;
}

// The workspace/project boundary root is constant for the lifetime of a project session, so its
// realpath (which may involve several syscalls to resolve symlinks, e.g. macOS `/var` ->
// `/private/var`) is cached instead of being recomputed on every single file request. This never
// weakens the boundary check itself: every actual file access still gets its own fresh realpath
// (see `validatePath`/`validateWritablePath`) and is compared against this cached, canonical root.
const WORKSPACE_ROOT_REALPATH_CACHE_MAX_ENTRIES = 32;

@Injectable()
export class FileValidationService {
  private static readonly PROTECTED_DIRECTORIES = new Set([resolve('/'), resolve(homedir()), resolve(process.cwd())]);
  private readonly workspaceRootRealpathCache = new Map<string, Promise<string>>();

  constructor(
    @InjectPinoLogger(FileValidationService.name)
    private readonly logger: PinoLogger,
  ) {}

  async validatePath(userPath: string, projectRoot?: string): Promise<string> {
    this.logger.debug({ userPathLength: userPath?.length ?? 0 }, 'Validating path');

    const absolutePath = this.resolveUserPath(userPath);

    const [resolved, error] = await ResultHelper.execute(() => realpath(absolutePath));

    if (error) {
      this.logger.error({ userPath, error }, 'Error validating path');
      throw new BadRequestException(`Invalid path — ${error.message}`);
    }

    this.assertNotProtectedSecretFile(resolved);

    if (projectRoot) {
      await this.assertWithinWorkspace(resolved, projectRoot, absolutePath, { allowUserDotAgentsReadOnly: true });
    }

    return resolved;
  }

  async validateWritablePath(userPath: string, projectRoot?: string): Promise<string> {
    this.logger.debug({ userPathLength: userPath?.length ?? 0 }, 'Validating writable path');

    const absolutePath = this.resolveUserPath(userPath);

    let resolved: string;
    if (this.getPathState(absolutePath) === 'exists') {
      resolved = await this.validateExistingWritablePath(userPath, absolutePath);
    } else {
      const existingAncestor = this.findExistingAncestor(dirname(absolutePath));
      const [resolvedAncestor, error] = await ResultHelper.execute(() => realpath(existingAncestor));

      if (error) {
        this.logger.error({ userPath, error }, 'Error validating writable path');
        throw new BadRequestException(`Invalid path — ${error.message}`);
      }

      const relativeTarget = relative(existingAncestor, absolutePath);
      if (relativeTarget === '') {
        throw new BadRequestException(`Invalid writable path "${userPath}"`);
      }

      resolved = resolve(resolvedAncestor, relativeTarget);
    }

    this.assertNotProtectedSecretFile(resolved);

    if (projectRoot) {
      await this.assertWithinWorkspace(resolved, projectRoot, absolutePath, { allowUserDotAgentsReadOnly: false });
    }

    return resolved;
  }

  private assertNotProtectedSecretFile(resolvedPath: string): void {
    const normalized = resolvedPath.replaceAll('\\', '/');
    const fileName = basename(normalized);
    let userAgentsRootNormalized: string | null = null;
    try {
      userAgentsRootNormalized = realpathSync(resolveDotAgentsUserRoot()).replaceAll('\\', '/');
    } catch {
      userAgentsRootNormalized = resolve(resolveDotAgentsUserRoot()).replaceAll('\\', '/');
    }
    const inUserAgentsRoot = Boolean(
      userAgentsRootNormalized && (normalized === `${userAgentsRootNormalized}/${fileName}` || normalized.startsWith(`${userAgentsRootNormalized}/`)),
    );
    if (
      fileName === '.local-secret-cache-key' ||
      fileName === '.oauth-key' ||
      ((fileName === '.env' || fileName.startsWith('.env.')) &&
        fileName !== '.env.example' &&
        fileName !== '.env.sample' &&
        fileName !== '.env.template' &&
        (normalized.includes('/.agents/') || normalized.endsWith('/.agents/.env') || inUserAgentsRoot))
    ) {
      throw new BadRequestException(`Access to secret file "${fileName}" is blocked. Use request_secrets instead.`);
    }
  }

  assertCanDeleteDirectory(dirPath: string): void {
    this.logger.debug({ pathLength: dirPath?.length ?? 0 }, 'Asserting directory can be deleted');

    const resolved = realpathSync(this.resolveUserPath(dirPath));

    if (FileValidationService.PROTECTED_DIRECTORIES.has(resolved)) {
      this.logger.error({ dirPath, resolved }, 'Error deleting directory');
      throw new BadRequestException(`Refusing to delete protected directory "${dirPath}"`);
    }
  }

  /**
   * Asserts that `resolvedPath` (already canonicalized by the caller via `realpath`, e.g. in
   * `validatePath`/`validateWritablePath`) sits inside `workspaceRoot`. The workspace root's own
   * realpath is cached (see class docs); the candidate path is never re-resolved here since it is
   * always passed in already canonical, which is what actually defeats symlink-escape attempts.
   *
   * When `allowUserDotAgentsReadOnly` is true (read/search paths only), `~/.agents/` is also
   * permitted read-only so agents can inspect user-tier memory natively.
   */
  async assertWithinWorkspace(
    resolvedPath: string,
    workspaceRoot: string | undefined,
    requestedPath?: string,
    options?: { allowUserDotAgentsReadOnly?: boolean },
  ): Promise<void> {
    if (!workspaceRoot?.trim()) return;

    const resolvedRoot = await this.getCachedWorkspaceRootRealpath(workspaceRoot);

    if (this.isPathInsideRoot(resolvedRoot, resolvedPath)) return;

    if (options?.allowUserDotAgentsReadOnly) {
      const userAgentsRoot = await this.getUserDotAgentsRealpath();
      if (userAgentsRoot && this.isPathInsideRoot(userAgentsRoot, resolvedPath)) return;
    }

    const requested = requestedPath ? resolve(requestedPath) : null;
    const requestedInsideBundle = requested && this.isPathInsideRoot(resolve(workspaceRoot), requested);
    if (requestedInsideBundle) {
      const memberRoots = await readWorkspaceBundleRoots(workspaceRoot);
      if (memberRoots.some((root) => this.isPathInsideRoot(root, resolvedPath))) return;
    }
    throw new BadRequestException(`Path "${resolvedPath}" is outside the workspace boundary "${resolvedRoot}"`);
  }

  private async getUserDotAgentsRealpath(): Promise<string | null> {
    const rawRoot = resolveDotAgentsUserRoot();
    try {
      return await realpath(rawRoot);
    } catch {
      return rawRoot;
    }
  }

  private isPathInsideRoot(root: string, candidate: string): boolean {
    const rel = relative(root, candidate);
    return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
  }

  private getCachedWorkspaceRootRealpath(workspaceRoot: string): Promise<string> {
    const key = this.resolveUserPath(workspaceRoot);
    const cached = this.workspaceRootRealpathCache.get(key);
    if (cached) return cached;

    const pending = realpath(key).catch((error) => {
      // Never cache failures: a missing/unmounted root should be retried on the next call.
      this.workspaceRootRealpathCache.delete(key);
      throw error;
    });

    if (this.workspaceRootRealpathCache.size >= WORKSPACE_ROOT_REALPATH_CACHE_MAX_ENTRIES) {
      const oldestKey = this.workspaceRootRealpathCache.keys().next().value;
      if (oldestKey !== undefined) this.workspaceRootRealpathCache.delete(oldestKey);
    }
    this.workspaceRootRealpathCache.set(key, pending);
    return pending;
  }

  formatDirEntry(entry: FormattableDirEntry) {
    this.logger.debug({ name: entry.name }, 'Formatting directory entry to JSON');

    return {
      name: entry.name,
      type: entry.isDirectory ? 'directory' : 'file',
      sizeBytes: entry.size,
      formattedSize: this.formatBytes(entry.size),
      dates: {
        modified: entry.updatedAt.toISOString(),
        created: entry.createdAt.toISOString(),
      },
      permissions: {
        readable: this.parseUnixPermissions(entry.mode),
        octal: (entry.mode & 0o777).toString(8),
      },
    };
  }

  private parseUnixPermissions(mode: number): string {
    const chars = ['-', '-', '-', '-', '-', '-', '-', '-', '-'];
    const flags = [0o400, 0o200, 0o100, 0o040, 0o020, 0o010, 0o004, 0o002, 0o001];
    const rwx = ['r', 'w', 'x'];

    flags.forEach((flag, index) => {
      if (mode & flag) {
        chars[index] = rwx[index % 3];
      }
    });

    return chars.join('');
  }

  private formatBytes(bytes: number, decimals = 2): string {
    if (bytes === 0) return '0 Bytes';

    const k = 1024;
    const dm = decimals < 0 ? 0 : decimals;
    const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));

    return `${parseFloat((bytes / k ** i).toFixed(dm))} ${sizes[i]}`;
  }

  private resolveUserPath(userPath: string): string {
    if (!userPath?.trim()) {
      throw new BadRequestException('Path is required');
    }

    const expandedPath = userPath === '~' || userPath.startsWith('~/') || userPath.startsWith('~\\') ? userPath.replace(/^~(?=$|[/\\])/, homedir()) : userPath;
    return resolve(expandedPath);
  }

  private async validateExistingWritablePath(userPath: string, absolutePath: string): Promise<string> {
    const [resolved, error] = await ResultHelper.execute(() => realpath(absolutePath));

    if (error) {
      this.logger.error({ userPath, error }, 'Error validating writable path');
      throw new BadRequestException(`Invalid path — ${error.message}`);
    }

    return resolved;
  }

  private findExistingAncestor(path: string): string {
    let current = resolve(path);

    while (this.getPathState(current) === 'missing') {
      const parent = dirname(current);
      if (parent === current) {
        throw new BadRequestException(`No existing parent directory found for "${path}"`);
      }
      current = parent;
    }

    return current;
  }

  private getPathState(path: string): 'exists' | 'missing' {
    try {
      lstatSync(path);
      return 'exists';
    } catch (error) {
      if (error instanceof Error && (error as NodeJS.ErrnoException).code === 'ENOENT') {
        return 'missing';
      }
      throw new BadRequestException(`Invalid path — ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
