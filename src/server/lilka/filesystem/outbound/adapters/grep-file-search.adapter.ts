import { Injectable } from '@nestjs/common';
import { ExecHelper } from '@server/shared/helpers/exec.helper';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { FilesystemEntryEntity } from '@/server/lilka/filesystem/domain/entities/filesystem-entry.entity';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import { FileSearchContract } from '../../domain/contracts/file-search.contract';
import { FileSearchMapper } from '../mappers/file-search.mapper';

@Injectable()
export class GrepFileSearchAdapter implements FileSearchContract {
  constructor(
    @InjectPinoLogger(GrepFileSearchAdapter.name)
    private readonly logger: PinoLogger,
    private readonly fileValidation: FileValidationService,
    private readonly mapper: FileSearchMapper,
  ) {}

  async searchFiles(dirPath: string, query: string, projectRoot?: string): Promise<FilesystemEntryEntity[]> {
    this.logger.info(`Searching files in ${dirPath}`);

    const validatedPath = await this.fileValidation.validatePath(dirPath, projectRoot);

    const args = this.buildGrepArgs(query, validatedPath);

    const { stdout } = await ExecHelper.execFile('grep', args);

    const results = this.mapper.toSearchResults(stdout);

    this.logger.info(`Search completed in ${validatedPath} with ${results.length} results`);

    return results;
  }

  private buildGrepArgs(query: string, searchPath: string): string[] {
    return ['-rn', '-I', '--', query, searchPath];
  }
}
