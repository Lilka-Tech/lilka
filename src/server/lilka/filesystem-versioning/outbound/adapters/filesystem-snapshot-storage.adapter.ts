import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { FilesystemSnapshotRepository } from '@/server/lilka/filesystem/domain/repositories/filesystem-snapshot.repository';
import type { UUID } from '@/server/shared/types/uuid';
import { FilesystemSnapshotStorageContract } from '../../domain/contracts/filesystem-snapshot-storage.contract';
import { FilesystemVersioningEntity } from '../../domain/entities/filesystem-versioning.entity';
import { FilesystemVersioningRepository } from '../../domain/repositories/filesystem-versioning.repository';

@Injectable()
export class FilesystemSnapshotStorageAdapter implements FilesystemSnapshotStorageContract {
  constructor(
    @InjectPinoLogger(FilesystemSnapshotStorageAdapter.name)
    private readonly logger: PinoLogger,
    private readonly snapshotRepository: FilesystemSnapshotRepository,
    private readonly versioningRepository: FilesystemVersioningRepository,
  ) {}

  async saveSnapshots(versioning: FilesystemVersioningEntity, input: Partial<FilesystemVersioningEntity>): Promise<FilesystemVersioningEntity> {
    const snapshots = input.snapshots ?? (input.filesystem ? [input.filesystem] : []);

    this.logger.info({ versioningId: versioning.id, count: snapshots.length }, 'Saving filesystem snapshots for versioning');

    if (snapshots.length === 0) {
      this.logger.info({ versioningId: versioning.id }, 'No filesystem snapshots to save for versioning');
      return versioning;
    }

    const createdSnapshots = await this.snapshotRepository.createSnapshots(versioning.id, snapshots);
    const updatedVersioning = await this.versioningRepository.attachFilesystemSnapshot(versioning.id, createdSnapshots[0].id);

    this.logger.info(
      { versioningId: versioning.id, count: createdSnapshots.length, filesystemSnapshotId: createdSnapshots[0].id },
      'Filesystem snapshots saved for versioning',
    );

    return updatedVersioning;
  }

  async hydrateSnapshots(versioning: FilesystemVersioningEntity): Promise<FilesystemVersioningEntity> {
    this.logger.info({ versioningId: versioning.id }, 'Hydrating filesystem snapshots for versioning');

    const snapshots = await this.snapshotRepository.findBySnapshotGroupId(versioning.id);
    versioning.snapshots = snapshots;
    versioning.entries = snapshots;

    this.logger.info({ versioningId: versioning.id, count: snapshots.length }, 'Filesystem snapshots hydrated for versioning');

    return versioning;
  }

  async hydrateSnapshotsList(versionings: FilesystemVersioningEntity[]): Promise<FilesystemVersioningEntity[]> {
    this.logger.info({ count: versionings.length }, 'Hydrating filesystem snapshots for versioning list');

    const versioningIds = versionings.map((versioning) => versioning.id);
    const snapshots = await this.snapshotRepository.findBySnapshotGroupIds(versioningIds);
    const snapshotsByVersioningId = new Map<UUID, typeof snapshots>();

    for (const snapshot of snapshots) {
      if (!snapshot.snapshotGroupId) continue;
      const group = snapshotsByVersioningId.get(snapshot.snapshotGroupId) ?? [];
      group.push(snapshot);
      snapshotsByVersioningId.set(snapshot.snapshotGroupId, group);
    }

    for (const versioning of versionings) {
      const versioningSnapshots = snapshotsByVersioningId.get(versioning.id) ?? [];
      versioning.snapshots = versioningSnapshots;
      versioning.entries = versioningSnapshots;
    }

    this.logger.info({ count: versionings.length, snapshotCount: snapshots.length }, 'Filesystem snapshots hydrated for versioning list');
    return versionings;
  }
}
