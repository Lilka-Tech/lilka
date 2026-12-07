import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { CloudProjectFileEntity } from '../domain/entities/cloud-project-file.entity';
import { CloudProjectFileRepository, type InsertInitialFileInput, type UpdateFileVersionInput } from '../domain/repositories/cloud-project-file.repository';

@Injectable()
export class TypeOrmCloudProjectFileRepository extends CloudProjectFileRepository {
  constructor(
    @InjectRepository(CloudProjectFileEntity)
    private readonly fileRepo: Repository<CloudProjectFileEntity>,
  ) {
    super();
  }

  async listByProject(projectId: string): Promise<CloudProjectFileEntity[]> {
    return this.fileRepo.find({ where: { projectId }, order: { path: 'ASC' } });
  }

  async findByPath(projectId: string, path: string): Promise<CloudProjectFileEntity | null> {
    return this.fileRepo.findOne({ where: { projectId, path } });
  }

  async insertInitial(input: InsertInitialFileInput): Promise<CloudProjectFileEntity> {
    return this.fileRepo.save(this.fileRepo.create({ ...input, version: 1, state: 'active' }));
  }

  async updateIfVersionMatches(
    projectId: string,
    path: string,
    expectedVersion: number,
    update: UpdateFileVersionInput,
  ): Promise<CloudProjectFileEntity | null> {
    const result = await this.fileRepo.update(
      { projectId, path, version: expectedVersion },
      { objectKey: update.objectKey, checksum: update.checksum, size: update.size, version: expectedVersion + 1 },
    );
    if (!result.affected) return null;
    return this.findByPath(projectId, path);
  }

  async deleteAllByProject(projectId: string): Promise<void> {
    await this.fileRepo.delete({ projectId });
  }
}
