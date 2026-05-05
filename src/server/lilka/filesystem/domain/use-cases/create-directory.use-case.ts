import { mkdir } from 'node:fs/promises';
import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import { FileValidationService } from '../services/file-validation.service';

@Injectable()
export class CreateDirectoryUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly fileValidator: FileValidationService,
  ) {}

  async execute(dirPath: string): Promise<{ success: boolean }> {
    this.logger.info(`input=${JSON.stringify({ dirPath })}`);
    try {
      const validatedPath = this.fileValidator.validatePath(dirPath);
      await mkdir(validatedPath, { recursive: true });

      this.logger.info(`completed`);
      return { success: true };
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
