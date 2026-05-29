import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { LocalFilesystemContract } from '@/server/lilka/filesystem/domain/contracts/local-filesystem.contract';
import { FilesystemSnapshotEntity } from '../entities/filesystem-snapshot.entity';

@Injectable()
export class MovePathUseCase {
  constructor(
    @InjectPinoLogger(MovePathUseCase.name)
    private readonly logger: PinoLogger,
    private readonly localFs: LocalFilesystemContract,
  ) {}

  async execute(sourcePath: string, destinationPath: string): Promise<FilesystemSnapshotEntity> {
    this.logger.info({ sourcePath, destinationPath }, 'Moving path');

    const result = await this.localFs.movePath(sourcePath, destinationPath);

    this.logger.info({ sourcePath, destinationPath }, 'Path moved');

    return result;
  }
}
