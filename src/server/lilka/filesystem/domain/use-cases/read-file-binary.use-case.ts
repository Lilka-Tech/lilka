import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { MimeHelper } from '../helpers/mime.helper';
import { FileValidationService } from '../services/file-validation.service';

@Injectable()
export class ReadFileBinaryUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly fileValidator: FileValidationService,
  ) {}

  async execute(filePath: string): Promise<{ base64: string; mimeType: string }> {
    this.logger.info(`input=${JSON.stringify({ filePath })}`);
    try {
      const validatedPath = this.fileValidator.validatePath(filePath);
      const ext = extname(validatedPath).toLowerCase();
      const mimeType = MimeHelper.resolve(ext);
      const buffer = await readFile(validatedPath);
      this.logger.info(`completed`);
      return { base64: buffer.toString('base64'), mimeType };
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
