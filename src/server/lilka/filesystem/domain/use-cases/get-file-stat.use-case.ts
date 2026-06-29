import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { LocalFilesystemContract } from '@/server/lilka/filesystem/domain/contracts/local-filesystem.contract';
import { FilesystemEntryEntity } from '@/server/lilka/filesystem/domain/entities/filesystem-entry.entity';

@Injectable()
export class GetFileStatUseCase {
  constructor(
    @InjectPinoLogger(GetFileStatUseCase.name)
    private readonly logger: PinoLogger,
    private readonly localFilesystem: LocalFilesystemContract,
  ) {}

  async execute(filePath: string, projectRoot?: string): Promise<FilesystemEntryEntity> {
    this.logger.info(`Getting file stat for ${filePath}`);

    const stat = await this.localFilesystem.getFileStat(filePath, projectRoot);

    this.logger.info(`File stat for ${filePath} loaded`);

    return stat;
  }
}
