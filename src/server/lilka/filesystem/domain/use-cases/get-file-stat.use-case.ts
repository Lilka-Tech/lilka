import { stat } from 'node:fs/promises';
import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { FileValidationService } from '../services/file-validation.service';
import type { FileStat } from '../types/filesystem.types';

@Injectable()
export class GetFileStatUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly fileValidator: FileValidationService,
  ) {}

  async execute(filePath: string): Promise<FileStat> {
    this.logger.info(`input=${JSON.stringify({ filePath })}`);
    try {
      const validatedPath = this.fileValidator.validatePath(filePath);
      const stats = await stat(validatedPath);
      const result = {
        size: stats.size,
        created: stats.birthtime?.toISOString() || 'N/A',
        modified: stats.mtime.toISOString(),
        accessed: stats.atime.toISOString(),
        isDirectory: stats.isDirectory(),
        isFile: stats.isFile(),
      };
      this.logger.info(`completed`);
      return result;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
