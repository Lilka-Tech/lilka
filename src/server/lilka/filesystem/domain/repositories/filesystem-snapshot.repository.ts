import type { UUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { type DeepPartial, In, type Repository } from 'typeorm';
import { FilesystemSnapshotEntity } from '../entities/filesystem-snapshot.entity';

@Injectable()
export class FilesystemSnapshotRepository {
  constructor(
    @InjectRepository(FilesystemSnapshotEntity)
    private readonly repository: Repository<FilesystemSnapshotEntity>,
    private readonly logger: PinoLogger,
  ) {}

  async createSnapshots(versioningId: UUID, snapshots: DeepPartial<FilesystemSnapshotEntity>[]): Promise<FilesystemSnapshotEntity[]> {
    this.logger.info({ versioningId, count: snapshots.length }, 'Creating filesystem snapshots');

    const entities = snapshots.map((snapshot) => this.repository.create({ ...snapshot, versioningId }));
    const result = await this.repository.save(entities);

    this.logger.info({ versioningId, count: result.length }, 'Filesystem snapshots created');

    return result;
  }

  async findByVersioningId(versioningId: UUID): Promise<FilesystemSnapshotEntity[]> {
    this.logger.info({ versioningId }, 'Querying filesystem snapshots by versioning id');

    const snapshots = await this.repository.find({
      where: { versioningId },
      order: { path: 'DESC' },
    });

    this.logger.info({ versioningId, count: snapshots.length }, 'Filesystem snapshots by versioning id queried');

    return snapshots;
  }

  async findByVersioningIds(versioningIds: UUID[]): Promise<FilesystemSnapshotEntity[]> {
    this.logger.info({ count: versioningIds.length }, 'Querying filesystem snapshots by versioning ids');
    if (versioningIds.length === 0) return [];

    const snapshots = await this.repository.find({
      where: { versioningId: In(versioningIds) },
      order: { path: 'DESC' },
    });

    this.logger.info({ count: snapshots.length }, 'Filesystem snapshots by versioning ids queried');

    return snapshots;
  }
}
