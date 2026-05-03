import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import { Result } from '@/server/shared/types/result-helper.type';
import { FilesystemContract } from '../contracts/filesystem.contract';
import type { EnrichedFile, EnrichedFolder, FileMeta } from '../dtos/cowork.dto';

@Injectable()
export class ListFolderEnrichedUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly filesystem: FilesystemContract,
  ) {}

  async execute(input: { path: string }): Promise<Result<EnrichedFolder>> {
    return ResultHelper.executeWithLogs(this.logger, `input=${JSON.stringify(input)}`, async () => {
      const files = await this.filesystem.listDirectory(input.path);
      const enriched = files.map((file) => this.toEnriched(file));

      return { path: input.path, files: enriched };
    });
  }

  private toEnriched(file: FileMeta): EnrichedFile {
    return { ...file };
  }
}
