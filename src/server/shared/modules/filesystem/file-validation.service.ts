import { lstatSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, relative, resolve } from 'node:path';
import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';

export interface FormattableDirEntry {
  name: string;
  isDirectory: boolean;
  size: number;
  updatedAt: Date;
  createdAt: Date;
  mode: number;
}

@Injectable()
export class FileValidationService {
  private static readonly PROTECTED_DIRECTORIES = new Set([resolve('/'), resolve(homedir()), resolve(process.cwd())]);

  constructor(
    @InjectPinoLogger(FileValidationService.name)
    private readonly logger: PinoLogger,
  ) {}

  async validatePath(userPath: string, projectRoot?: string): Promise<string> {
    this.logger.debug({ userPathLength: userPath?.length ?? 0 }, 'Validating path');

    const absolutePath = this.resolveUserPath(userPath);

    const [resolved, error] = await ResultHelper.execute(() => realpathSync(absolutePath));

    if (error) {
      this.logger.error({ userPath, error }, 'Error validating path');
      throw new BadRequestException(`Invalid path — ${error.message}`);
    }

    if (projectRoot) {
      this.assertWithinWorkspace(resolved, projectRoot);
    }

    return resolved;
  }

  async validateWritablePath(userPath: string, projectRoot?: string): Promise<string> {
    this.logger.debug({ userPathLength: userPath?.length ?? 0 }, 'Validating writable path');

    const absolutePath = this.resolveUserPath(userPath);

    let resolved: string;
    if (this.getPathState(absolutePath) === 'exists') {
      resolved = this.validateExistingWritablePath(userPath, absolutePath);
    } else {
      const existingAncestor = this.findExistingAncestor(dirname(absolutePath));
      const [resolvedAncestor, error] = await ResultHelper.execute(() => realpathSync(existingAncestor));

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

    if (projectRoot) {
      this.assertWithinWorkspace(resolved, projectRoot);
    }

    return resolved;
  }

  assertCanDeleteDirectory(dirPath: string): void {
    this.logger.debug({ pathLength: dirPath?.length ?? 0 }, 'Asserting directory can be deleted');

    const resolved = realpathSync(this.resolveUserPath(dirPath));

    if (FileValidationService.PROTECTED_DIRECTORIES.has(resolved)) {
      this.logger.error({ dirPath, resolved }, 'Error deleting directory');
      throw new BadRequestException(`Refusing to delete protected directory "${dirPath}"`);
    }
  }

  assertWithinWorkspace(resolvedPath: string, workspaceRoot: string | undefined): void {
    if (!workspaceRoot?.trim()) return;

    const resolvedRoot = realpathSync(this.resolveUserPath(workspaceRoot));
    const canonicalPath = this.canonicalizeBoundaryPath(resolvedPath);

    if (!canonicalPath.startsWith(`${resolvedRoot}/`) && canonicalPath !== resolvedRoot) {
      throw new BadRequestException(`Path "${canonicalPath}" is outside the workspace boundary "${resolvedRoot}"`);
    }
  }

  private canonicalizeBoundaryPath(resolvedPath: string): string {
    try {
      return realpathSync(resolvedPath);
    } catch (error) {
      if (error instanceof Error && (error as NodeJS.ErrnoException).code === 'ENOENT') {
        return resolve(resolvedPath);
      }
      throw error;
    }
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

  private validateExistingWritablePath(userPath: string, absolutePath: string): string {
    let resolved: string;
    try {
      resolved = realpathSync(absolutePath);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error({ userPath, error }, 'Error validating writable path');
      throw new BadRequestException(`Invalid path — ${message}`);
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
