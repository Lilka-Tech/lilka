import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { FilesystemSnapshotEntity } from '@/server/lilka/filesystem/domain/entities/filesystem-snapshot.entity';
import { LocalFilesystemContract } from '../contracts/local-filesystem.contract';

@Injectable()
export class GetFileStatUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly localFilesystem: LocalFilesystemContract,
  ) {}

  async execute(filePath: string): Promise<FilesystemSnapshotEntity> {
    this.logger.info(`Getting file stat for ${filePath}`);

    try {
      const stat = await this.localFilesystem.getFileStat(filePath);

      this.logger.info(`File stat for ${filePath} loaded`);

      return stat;
    } catch (error) {
      this.logger.error(`File stat for ${filePath} failed: ${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
