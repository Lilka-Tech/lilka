import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { type FilesystemRestoreResult, LocalFilesystemContract } from '../contracts/local-filesystem.contract';
import { FilesystemSnapshotEntity } from '../entities/filesystem-snapshot.entity';

@Injectable()
export class RestoreFilesystemStateUseCase {
  constructor(
    @InjectPinoLogger(RestoreFilesystemStateUseCase.name)
    private readonly logger: PinoLogger,
    private readonly localFs: LocalFilesystemContract,
  ) {}

  async execute(snapshots: FilesystemSnapshotEntity[]): Promise<FilesystemRestoreResult> {
    this.logger.info({ count: snapshots.length }, 'Restoring filesystem state');

    const result = await this.localFs.restore(snapshots);

    this.logger.info(
      {
        count: snapshots.length,
        status: result.status,
        restoredCount: result.restoredCount,
        failedCount: result.failedCount,
      },
      'Filesystem state restore completed',
    );

    return result;
  }
}
