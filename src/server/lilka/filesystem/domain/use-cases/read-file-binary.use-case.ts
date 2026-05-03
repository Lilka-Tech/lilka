import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import { Result } from '@/server/shared/types/result-helper.type';
import { MimeHelper } from '../helpers/mime.helper';
import { FileValidationService } from '../services/file-validation.service';

@Injectable()
export class ReadFileBinaryUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly fileValidator: FileValidationService,
  ) {}

  async execute(filePath: string): Promise<Result<{ base64: string; mimeType: string }>> {
    return ResultHelper.executeWithLogs(this.logger, `input=${JSON.stringify({ filePath })}`, async () => {
      const validatedPath = this.fileValidator.validatePath(filePath);
      const ext = extname(validatedPath).toLowerCase();
      const mimeType = MimeHelper.resolve(ext);
      const buffer = await readFile(validatedPath);
      return { base64: buffer.toString('base64'), mimeType };
    });
  }
}
