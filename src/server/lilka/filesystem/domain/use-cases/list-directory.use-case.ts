import { opendir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import { Result } from '@/server/shared/types/result-helper.type';
import type { DirectoryEntry } from '../dtos/filesystem.dto';
import { FileValidationService } from '../services/file-validation.service';

type NodeErrnoLike = {
  code?: string | number;
  killed?: boolean;
  message?: string;
};

function toNodeErrno(error: unknown): NodeErrnoLike | null {
  if (typeof error !== 'object' || error === null) return null;
  return error as NodeErrnoLike;
}

@Injectable()
export class ListDirectoryUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly fileValidator: FileValidationService,
  ) {}

  async execute(dirPath: string): Promise<Result<DirectoryEntry[]>> {
    return ResultHelper.executeWithLogs(this.logger, `input=${JSON.stringify({ dirPath })}`, async () => {
      const validatedPath = this.fileValidator.validatePath(dirPath);
      const dir = await opendir(validatedPath);
      const entries: DirectoryEntry[] = [];

      for await (const entry of dir) {
        const fullPath = join(validatedPath, entry.name);
        try {
          const stats = await stat(fullPath);
          entries.push({
            name: entry.name,
            isDirectory: entry.isDirectory(),
            size: stats.size,
            mtime: stats.mtime.toISOString(),
          });
        } catch (error: unknown) {
          const err = toNodeErrno(error);
          this.logger.warn({ name: entry.name, error: err?.message ?? 'unknown error' }, 'Skipping unstat entry');
        }
      }

      entries.sort((a, b) => {
        if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
        return a.name.localeCompare(b.name);
      });

      return entries;
    });
  }
}
