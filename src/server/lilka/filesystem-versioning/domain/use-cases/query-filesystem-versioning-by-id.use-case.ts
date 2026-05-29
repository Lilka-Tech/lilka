import type { UUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { FilesystemSnapshotStorageContract } from '../contracts/filesystem-snapshot-storage.contract';
import { FilesystemVersioningEntity } from '../entities/filesystem-versioning.entity';
import { FilesystemVersioningRepository } from '../repositories/filesystem-versioning.repository';

@Injectable()
export class QueryFilesystemVersioningByIdUseCase {
  constructor(
    @InjectPinoLogger(QueryFilesystemVersioningByIdUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repository: FilesystemVersioningRepository,
    private readonly snapshotStorage: FilesystemSnapshotStorageContract,
  ) {}

  async execute(id: UUID): Promise<FilesystemVersioningEntity> {
    this.logger.info({ id }, 'Querying filesystem versioning record by id');

    const versioning = await this.repository.findById(id);
    const hydrated = await this.snapshotStorage.hydrateSnapshots(versioning);

    this.logger.info({ id }, 'Filesystem versioning record queried');

    return hydrated;
  }
}
