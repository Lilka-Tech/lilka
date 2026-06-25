import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { FilesystemEntryEntity } from '@/server/lilka/filesystem/domain/entities/filesystem-entry.entity';
import { LocalFilesystemContract } from '../contracts/local-filesystem.contract';

@Injectable()
export class ListDirectoryUseCase {
  constructor(
    @InjectPinoLogger(ListDirectoryUseCase.name)
    private readonly logger: PinoLogger,
    private readonly localFilesystem: LocalFilesystemContract,
  ) {}

  async execute(dirPath: string, projectRoot?: string): Promise<FilesystemEntryEntity[]> {
    this.logger.info(`Listing directory ${dirPath}`);

    const entries = await this.localFilesystem.listDirectory(dirPath, projectRoot);

    this.logger.info(`Directory ${dirPath} listed with ${entries.length} entries`);

    return entries;
  }
}
