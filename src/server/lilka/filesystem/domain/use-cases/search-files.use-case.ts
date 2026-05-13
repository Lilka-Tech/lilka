import { BadRequestException, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { FilesystemSnapshotEntity } from '@/server/lilka/filesystem/domain/entities/filesystem-snapshot.entity';
import { FileSearchContract } from '../contracts/file-search.contract';

@Injectable()
export class SearchFilesUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly fileSearch: FileSearchContract,
  ) {}

  async execute(dirPath: string, query: string): Promise<FilesystemSnapshotEntity[]> {
    this.logger.info(`Searching files in ${dirPath}`);

    try {
      if (!query.trim()) {
        throw new BadRequestException('Search query cannot be empty');
      }

      const results = await this.fileSearch.searchFiles(dirPath, query);

      this.logger.info(`Search in ${dirPath} completed with ${results.length} results`);

      return results;
    } catch (error) {
      this.logger.error(`Search in ${dirPath} failed: ${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
