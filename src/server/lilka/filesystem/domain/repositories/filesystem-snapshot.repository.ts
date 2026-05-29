import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { type DeepPartial, In, type Repository } from 'typeorm';
import type { UUID } from '@/server/shared/types/uuid';
import { FilesystemSnapshotEntity } from '../entities/filesystem-snapshot.entity';

@Injectable()
export class FilesystemSnapshotRepository {
  constructor(
    @InjectRepository(FilesystemSnapshotEntity)
    private readonly repository: Repository<FilesystemSnapshotEntity>,
    @InjectPinoLogger(FilesystemSnapshotRepository.name)
    private readonly logger: PinoLogger,
  ) {}

  async createSnapshots(snapshotGroupId: UUID, snapshots: DeepPartial<FilesystemSnapshotEntity>[]): Promise<FilesystemSnapshotEntity[]> {
    this.logger.info({ snapshotGroupId, count: snapshots.length }, 'Creating filesystem snapshots');

    const entities = snapshots.map((snapshot) => this.repository.create({ ...snapshot, snapshotGroupId }));
    const result = await this.repository.save(entities);

    this.logger.info({ snapshotGroupId, count: result.length }, 'Filesystem snapshots created');

    return result;
  }

  async createSnapshot(snapshot: DeepPartial<FilesystemSnapshotEntity>): Promise<FilesystemSnapshotEntity> {
    this.logger.info({ path: snapshot.path }, 'Creating filesystem snapshot');

    const result = await this.repository.save(this.repository.create(snapshot));

    this.logger.info({ snapshotId: result.id, path: result.path }, 'Filesystem snapshot created');

    return result;
  }

  async findBySnapshotGroupId(snapshotGroupId: UUID): Promise<FilesystemSnapshotEntity[]> {
    this.logger.info({ snapshotGroupId }, 'Querying filesystem snapshots by group id');

    const snapshots = await this.repository.find({
      where: { snapshotGroupId },
      order: { path: 'DESC' },
    });

    this.logger.info({ snapshotGroupId, count: snapshots.length }, 'Filesystem snapshots by group id queried');

    return snapshots;
  }

  async findBySnapshotGroupIds(snapshotGroupIds: UUID[]): Promise<FilesystemSnapshotEntity[]> {
    this.logger.info({ count: snapshotGroupIds.length }, 'Querying filesystem snapshots by group ids');
    if (snapshotGroupIds.length === 0) return [];

    const snapshots = await this.repository.find({
      where: { snapshotGroupId: In(snapshotGroupIds) },
      order: { path: 'DESC' },
    });

    this.logger.info({ count: snapshots.length }, 'Filesystem snapshots by group ids queried');

    return snapshots;
  }
}
