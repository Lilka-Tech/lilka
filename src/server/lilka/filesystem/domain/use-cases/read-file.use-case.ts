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
    this.logger.info({ filePath }, 'Reading file');
    const validatedPath = this.fileValidator.validatePath(filePath);
    return readFile(validatedPath, 'utf-8');
  }
}
