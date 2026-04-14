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
    this.logger.info({ filePath }, 'Getting file stat');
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
  }
}
