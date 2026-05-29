import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { LocalFilesystemContract } from '@/server/lilka/filesystem/domain/contracts/local-filesystem.contract';
import { FilesystemSnapshotEntity } from '@/server/lilka/filesystem/domain/entities/filesystem-snapshot.entity';

@Injectable()
export class GetFileStatUseCase {
  constructor(
    @InjectPinoLogger(GetFileStatUseCase.name)
    private readonly logger: PinoLogger,
    private readonly localFilesystem: LocalFilesystemContract,
  ) {}

  async execute(filePath: string): Promise<FilesystemSnapshotEntity> {
    this.logger.info(`Getting file stat for ${filePath}`);

    const stat = await this.localFilesystem.getFileStat(filePath);

    this.logger.info(`File stat for ${filePath} loaded`);

    return stat;
  }
}
