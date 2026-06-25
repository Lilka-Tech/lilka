import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { LocalFilesystemContract } from '@/server/lilka/filesystem/domain/contracts/local-filesystem.contract';
import { FilesystemEntryEntity } from '../entities/filesystem-entry.entity';

@Injectable()
export class CopyPathUseCase {
  constructor(
    @InjectPinoLogger(CopyPathUseCase.name)
    private readonly logger: PinoLogger,
    private readonly localFs: LocalFilesystemContract,
  ) {}

  async execute(sourcePath: string, destinationPath: string, projectRoot?: string): Promise<FilesystemEntryEntity> {
    this.logger.info({ sourcePath, destinationPath }, 'Copying path');

    const result = await this.localFs.copyPath(sourcePath, destinationPath, projectRoot);

    this.logger.info({ sourcePath, destinationPath }, 'Path copied');

    return result;
  }
}
