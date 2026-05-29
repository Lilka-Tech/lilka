import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { FilesystemSnapshotStorageContract } from '../contracts/filesystem-snapshot-storage.contract';
import { FilesystemVersioningEntity } from '../entities/filesystem-versioning.entity';
import { FilesystemVersioningRepository } from '../repositories/filesystem-versioning.repository';

@Injectable()
export class CreateVersioningUseCase {
  constructor(
    @InjectPinoLogger(CreateVersioningUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repository: FilesystemVersioningRepository,
    private readonly snapshotStorage: FilesystemSnapshotStorageContract,
  ) {}

  async execute(input: Partial<FilesystemVersioningEntity>): Promise<FilesystemVersioningEntity> {
    this.logger.info({ operation: input.operation }, 'Saving filesystem versioning data');

    const record = await this.repository.createVersioning(input);

    await this.snapshotStorage.saveSnapshots(record, input);

    this.logger.info({ versioningId: record.id }, 'Filesystem versioning data saved');

    return this.repository.findById(record.id);
  }
}
