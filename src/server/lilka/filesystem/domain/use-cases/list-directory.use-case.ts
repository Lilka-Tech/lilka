import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { FilesystemSnapshotEntity } from '@/server/lilka/filesystem/domain/entities/filesystem-snapshot.entity';
import { LocalFilesystemContract } from '../contracts/local-filesystem.contract';

@Injectable()
export class ListDirectoryUseCase {
  constructor(
    @InjectPinoLogger(ListDirectoryUseCase.name)
    private readonly logger: PinoLogger,
    private readonly localFilesystem: LocalFilesystemContract,
  ) {}

  async execute(dirPath: string): Promise<FilesystemSnapshotEntity[]> {
    this.logger.info(`Listing directory ${dirPath}`);

    const entries = await this.localFilesystem.listDirectory(dirPath);

    this.logger.info(`Directory ${dirPath} listed with ${entries.length} entries`);

    return entries;
  }
}
