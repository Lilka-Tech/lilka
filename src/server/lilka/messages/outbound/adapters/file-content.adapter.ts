import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ReadFileUseCase } from '@/server/lilka/filesystem/domain/use-cases/read-file.use-case';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { Result } from '@/server/shared/types/result-helper.type';
import { FileContentContract } from '../../domain/contracts/file-content.contract';

@Injectable()
export class FileContentAdapter implements FileContentContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly readFileUseCase: ReadFileUseCase,
  ) {}

  async readText(path: string): Promise<Result<string>> {
    this.logger.info(`input=${JSON.stringify({ path })}`);
    try {
      const content = await this.readFileUseCase.execute(path);
      this.logger.info('completed');
      return ResultHelper.ok(content);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.warn(`error=${error.message}`);
      return ResultHelper.fail(error);
    }
  }
}
