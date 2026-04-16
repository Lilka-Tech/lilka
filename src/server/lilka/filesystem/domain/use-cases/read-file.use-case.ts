import { readFile } from 'node:fs/promises';
import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { FileValidationService } from '../services/file-validation.service';

@Injectable()
export class ReadFileUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly fileValidator: FileValidationService,
  ) {}

  async execute(filePath: string): Promise<string> {
    this.logger.info(`input=${JSON.stringify({ filePath })}`);
    try {
      const validatedPath = this.fileValidator.validatePath(filePath);
      const content = await readFile(validatedPath, 'utf-8');
      this.logger.info(`completed`);
      return content;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
