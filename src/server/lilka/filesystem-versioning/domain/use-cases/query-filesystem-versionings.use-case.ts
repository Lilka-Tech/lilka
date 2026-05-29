import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { FilesystemSnapshotStorageContract } from '../contracts/filesystem-snapshot-storage.contract';
import { FilesystemVersioningEntity } from '../entities/filesystem-versioning.entity';
import { FilesystemVersioningRepository } from '../repositories/filesystem-versioning.repository';

@Injectable()
export class QueryFilesystemVersioningsUseCase {
  constructor(
    @InjectPinoLogger(QueryFilesystemVersioningsUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repository: FilesystemVersioningRepository,
    private readonly snapshotStorage: FilesystemSnapshotStorageContract,
  ) {}

  async execute(query: Partial<FilesystemVersioningEntity> = {}): Promise<FilesystemVersioningEntity[]> {
    this.logger.info({ query }, 'Querying filesystem versioning records');

    const versionings = await this.repository.findAll(query);
    const hydrated = await this.snapshotStorage.hydrateSnapshotsList(versionings);

    this.logger.info({ count: hydrated.length }, 'Filesystem versioning records queried');

    return hydrated;
  }
}
