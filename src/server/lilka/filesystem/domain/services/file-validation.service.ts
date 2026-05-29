import { realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import { FilesystemSnapshotEntity } from '../entities/filesystem-snapshot.entity';

@Injectable()
export class FileValidationService {
  private static readonly PROTECTED_DIRECTORIES = new Set([resolve('/'), resolve(homedir()), resolve(process.cwd())]);

  constructor(
    @InjectPinoLogger(FileValidationService.name)
    private readonly logger: PinoLogger,
  ) {}

  async validatePath(userPath: string): Promise<string> {
    this.logger.debug({ userPathLength: userPath?.length ?? 0 }, 'Validating path');

    const expandedPath = userPath.startsWith('~') ? userPath.replace('~', homedir()) : userPath;

    const [resolved, error] = await ResultHelper.execute(() => realpathSync(resolve(expandedPath)));

    if (error) {
      this.logger.error({ userPath, error }, 'Error validating path');
      throw new BadRequestException(`Invalid path — ${error.message}`);
    }

    return resolved;
  }

  assertCanDeleteDirectory(dirPath: string): void {
    this.logger.debug({ pathLength: dirPath?.length ?? 0 }, 'Asserting directory can be deleted');

    const resolved = resolve(dirPath);

    if (FileValidationService.PROTECTED_DIRECTORIES.has(resolved)) {
      this.logger.error({ dirPath, resolved }, 'Error deleting directory');
      throw new BadRequestException(`Refusing to delete protected directory "${dirPath}"`);
    }
  }

  formatDirEntry(entry: Pick<FilesystemSnapshotEntity, 'name' | 'isDirectory' | 'size' | 'mtime' | 'updatedAt' | 'createdAt' | 'mode'>) {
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
}
