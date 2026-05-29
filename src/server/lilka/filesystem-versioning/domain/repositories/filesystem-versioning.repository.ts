import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { type DeepPartial, type FindOptionsWhere, type Repository } from 'typeorm';
import type { UUID } from '@/server/shared/types/uuid';
import { FilesystemVersioningEntity } from '../entities/filesystem-versioning.entity';

@Injectable()
export class FilesystemVersioningRepository {
  constructor(
    @InjectRepository(FilesystemVersioningEntity)
    private readonly repository: Repository<FilesystemVersioningEntity>,
    @InjectPinoLogger(FilesystemVersioningRepository.name)
    private readonly logger: PinoLogger,
  ) {}

  async createVersioning(data: DeepPartial<FilesystemVersioningEntity>): Promise<FilesystemVersioningEntity> {
    this.logger.info({ operation: data.operation }, 'Creating filesystem versioning');

    const versioning = await this.repository.save(this.repository.create(data));

    this.logger.info({ versioningId: versioning.id }, 'Filesystem versioning created');

    return this.findById(versioning.id);
  }

  async findAll(query: Partial<FilesystemVersioningEntity> = {}): Promise<FilesystemVersioningEntity[]> {
    this.logger.info({ query }, 'Querying filesystem versioning records');

    const where: FindOptionsWhere<FilesystemVersioningEntity> = {};

    if (query.conversationId) where.conversationId = query.conversationId;
    if (query.messageId) where.messageId = query.messageId;
    if (query.agentRunId) where.agentRunId = query.agentRunId;
    if (query.status) where.status = query.status;

    const records = await this.repository.find({ where, order: { createdAt: 'DESC' } });

    this.logger.info({ count: records.length }, 'Filesystem versioning records queried');

    return records;
  }

  async findById(id: UUID): Promise<FilesystemVersioningEntity> {
    this.logger.info({ versioningId: id }, 'Querying filesystem versioning');

    const versioning = await this.repository.findOne({ where: { id } });

    if (!versioning) {
      this.logger.info({ versioningId: id }, 'Filesystem versioning not found');
      throw new NotFoundException(`Filesystem versioning ${id} not found`);
    }

    this.logger.info({ versioningId: id }, 'Filesystem versioning found');

    return versioning;
  }

  async markApplied(id: UUID): Promise<FilesystemVersioningEntity> {
    this.logger.info({ versioningId: id }, 'Marking filesystem versioning applied');

    await this.repository.update(id, { status: 'applied', appliedAt: new Date(), error: null });

    this.logger.info({ versioningId: id }, 'Filesystem versioning marked applied');

    return this.findById(id);
  }

  async attachFilesystemSnapshot(id: UUID, filesystemSnapshotId: UUID): Promise<FilesystemVersioningEntity> {
    this.logger.info({ versioningId: id, filesystemSnapshotId }, 'Attaching filesystem snapshot to versioning');

    await this.repository.update(id, { filesystemSnapshotId });

    this.logger.info({ versioningId: id, filesystemSnapshotId }, 'Filesystem snapshot attached to versioning');

    return this.findById(id);
  }

  async markRolledBack(id: UUID): Promise<FilesystemVersioningEntity> {
    this.logger.info({ versioningId: id }, 'Marking filesystem versioning rolled back');

    await this.repository.update(id, { status: 'rolled_back', rolledBackAt: new Date(), error: null });

    this.logger.info({ versioningId: id }, 'Filesystem versioning marked rolled back');

    return this.findById(id);
  }

  async markFailed(id: UUID, error: string): Promise<FilesystemVersioningEntity> {
    this.logger.info({ versioningId: id }, 'Marking filesystem versioning failed');

    await this.repository.update(id, { status: 'failed', error });

    this.logger.info({ versioningId: id }, 'Filesystem versioning marked failed');

    return this.findById(id);
  }
}
