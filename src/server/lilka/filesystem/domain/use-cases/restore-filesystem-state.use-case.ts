import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { LocalFilesystemContract } from '../contracts/local-filesystem.contract';
import { FilesystemSnapshotEntity } from '../entities/filesystem-snapshot.entity';

@Injectable()
export class RestoreFilesystemStateUseCase {
  constructor(
    @InjectPinoLogger(RestoreFilesystemStateUseCase.name)
    private readonly logger: PinoLogger,
    private readonly localFs: LocalFilesystemContract,
  ) {}

  async execute(snapshots: FilesystemSnapshotEntity[]): Promise<FilesystemSnapshotEntity> {
    this.logger.info({ count: snapshots.length }, 'Restoring filesystem state');

    const result = await this.localFs.restore(snapshots);

    this.logger.info({ count: snapshots.length }, 'Filesystem state restored');

    return result;
  }
}
