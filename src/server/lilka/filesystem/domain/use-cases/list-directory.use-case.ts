import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { FilesystemSnapshotEntity } from '@/server/lilka/filesystem/domain/entities/filesystem-snapshot.entity';
import { LocalFilesystemContract } from '../contracts/local-filesystem.contract';

@Injectable()
export class ListDirectoryUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly localFilesystem: LocalFilesystemContract,
  ) {}

  async execute(dirPath: string): Promise<FilesystemSnapshotEntity[]> {
    this.logger.info(`Listing directory ${dirPath}`);

    try {
      const entries = await this.localFilesystem.listDirectory(dirPath);

      this.logger.info(`Directory ${dirPath} listed with ${entries.length} entries`);

      return entries;
    } catch (error) {
      this.logger.error(`Directory ${dirPath} listing failed: ${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
