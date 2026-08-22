import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { GetFileStatUseCase } from '@/server/lilka/filesystem/domain/use-cases/get-file-stat.use-case';
import { ReadFileUseCase } from '@/server/lilka/filesystem/domain/use-cases/read-file.use-case';
import { ReadFileBinaryUseCase } from '@/server/lilka/filesystem/domain/use-cases/read-file-binary.use-case';
import { MimeHelper } from '@/server/shared/helpers/mime.helper';
import type { BinaryFileContent } from '../../domain/contracts/file-content.contract';
import { FileContentContract } from '../../domain/contracts/file-content.contract';

@Injectable()
export class FileContentAdapter implements FileContentContract {
  constructor(
    @InjectPinoLogger(FileContentAdapter.name)
    private readonly logger: PinoLogger,
    private readonly readFileUseCase: ReadFileUseCase,
    private readonly readFileBinaryUseCase: ReadFileBinaryUseCase,
    private readonly getFileStatUseCase: GetFileStatUseCase,
  ) {}

  async readText(path: string): Promise<string> {
    this.logger.debug(`input=${JSON.stringify({ path })}`);
    try {
      const file = await this.readFileUseCase.execute(path);
      const result = typeof file.content === 'string' ? file.content : (file.stringContent ?? '');
      this.logger.debug('completed');
      return result;
    } catch (err) {
      this.logError(err);
      throw err;
    }
  }

  async readBinary(path: string): Promise<BinaryFileContent> {
    this.logger.debug(`input=${JSON.stringify({ path })}`);
    try {
      const file = await this.readFileBinaryUseCase.execute(path);
      const content = Buffer.isBuffer(file.content) ? file.content.toString('base64') : (file.base64 ?? '');
      const result = { base64: content, mimeType: MimeHelper.normalize(file.mimeType) };
      this.logger.debug('completed');
      return result;
    } catch (err) {
      this.logError(err);
      throw err;
    }
  }

  async stat(path: string): Promise<{ size: number; isFile: boolean }> {
    this.logger.debug(`input=${JSON.stringify({ path })}`);
    try {
      const stat = await this.getFileStatUseCase.execute(path);
      const result = { size: stat.size, isFile: stat.isFile === true };
      this.logger.debug('completed');
      return result;
    } catch (err) {
      this.logError(err);
      throw err;
    }
  }

  private logError(error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    this.logger.error(`error=${message}`);
  }
}
