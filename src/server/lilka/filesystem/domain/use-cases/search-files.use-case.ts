import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { FileSearchContract } from '@/server/lilka/filesystem/domain/contracts/file-search.contract';
import { FilesystemEntryEntity } from '@/server/lilka/filesystem/domain/entities/filesystem-entry.entity';

@Injectable()
export class SearchFilesUseCase {
  constructor(
    @InjectPinoLogger(SearchFilesUseCase.name)
    private readonly logger: PinoLogger,
    private readonly fileSearch: FileSearchContract,
  ) {}

  async execute(dirPath: string, query: string, projectRoot?: string): Promise<FilesystemEntryEntity[]> {
    this.logger.info(`Searching files in ${dirPath}`);

    if (!query.trim()) {
       throw new BadRequestException('Search query cannot be empty');
    }

    const results = await this.fileSearch.searchFiles(dirPath, query, projectRoot);

    this.logger.info(`Search in ${dirPath} completed with ${results.length} results`);

    return results;
  }
}
