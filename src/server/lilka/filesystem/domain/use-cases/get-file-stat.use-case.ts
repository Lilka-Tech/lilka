import { stat } from 'node:fs/promises';
import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import { Result } from '@/server/shared/types/result-helper.type';
import type { FileStat } from '../dtos/filesystem.dto';
import { FileValidationService } from '../services/file-validation.service';

@Injectable()
export class GetFileStatUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly fileValidator: FileValidationService,
  ) {}

  async execute(filePath: string): Promise<Result<FileStat>> {
    return ResultHelper.executeWithLogs(this.logger, `input=${JSON.stringify({ filePath })}`, async () => {
      const validatedPath = this.fileValidator.validatePath(filePath);
      const stats = await stat(validatedPath);
      return {
        size: stats.size,
        created: stats.birthtime?.toISOString() || 'N/A',
        modified: stats.mtime.toISOString(),
        accessed: stats.atime.toISOString(),
        isDirectory: stats.isDirectory(),
        isFile: stats.isFile(),
      };
    });
  }
}
