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
    const stdout = await this.runSearch(query, validatedPath);

    const results = this.mapper.toSearchResults(stdout);

    this.logger.info(`Search completed in ${validatedPath} with ${results.length} results`);

    return results;
  }

  private async runSearch(query: string, searchPath: string): Promise<string> {
    try {
      const { stdout } = await ExecHelper.execFile('rg', this.buildRgArgs(query, searchPath));
      return stdout;
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') throw error;
      const { stdout } = await ExecHelper.execFile('grep', this.buildGrepArgs(query, searchPath));
      return stdout;
    }
  }

  private buildRgArgs(query: string, searchPath: string): string[] {
    return [
      '-n',
      '--no-heading',
      '--with-filename',
      '--color',
      'never',
      '--no-ignore',
      '--hidden',
      '--glob',
      '!.git',
      '--glob',
      '!node_modules',
      '-e',
      query,
      searchPath,
    ];
  }

  private buildGrepArgs(query: string, searchPath: string): string[] {
    return ['-rn', '-I', '-E', '-H', '--exclude-dir=.git', '--exclude-dir=node_modules', '--', query, searchPath];
  }
}
