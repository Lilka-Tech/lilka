import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { FilesystemSnapshotStorageContract } from '../contracts/filesystem-snapshot-storage.contract';
import { FilesystemVersioningEntity } from '../entities/filesystem-versioning.entity';
import { FilesystemVersioningRepository } from '../repositories/filesystem-versioning.repository';

@Injectable()
export class GetRollbackDataUseCase {
  constructor(
    @InjectPinoLogger(GetRollbackDataUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repository: FilesystemVersioningRepository,
    private readonly snapshotStorage: FilesystemSnapshotStorageContract,
  ) {}

  async execute(id: UUID): Promise<FilesystemVersioningEntity> {
    this.logger.info({ id }, 'Fetching rollback data');

    const versioning = await this.repository.findById(id);
    const hydrated = await this.snapshotStorage.hydrateSnapshots(versioning);

    this.logger.info({ id }, 'Rollback data fetched');

    return hydrated;
  }
}
