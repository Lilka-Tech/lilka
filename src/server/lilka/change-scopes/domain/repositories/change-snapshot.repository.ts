import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { ChangeSnapshotEntity } from '../entities/change-snapshot.entity';

@Injectable()
export class ChangeSnapshotRepository {
  constructor(@InjectRepository(ChangeSnapshotEntity) private readonly repository: Repository<ChangeSnapshotEntity>) {}

  findById(id: string): Promise<ChangeSnapshotEntity | null> {
    return this.repository.findOne({ where: { id } });
  }

  findByScopeAndVersion(scopeId: string, version: number): Promise<ChangeSnapshotEntity | null> {
    return this.repository.findOne({ where: { scopeId, repositoryScopeId: IsNull(), version } });
  }

  findByRepositoryAndVersion(repositoryScopeId: string, version: number): Promise<ChangeSnapshotEntity | null> {
    return this.repository.findOne({ where: { repositoryScopeId, version } });
  }

  findLatestByScopeId(scopeId: string): Promise<ChangeSnapshotEntity | null> {
    return this.repository.findOne({ where: { scopeId, repositoryScopeId: IsNull() }, order: { version: 'DESC' } });
  }

  findLatestByRepositoryId(repositoryScopeId: string): Promise<ChangeSnapshotEntity | null> {
    return this.repository.findOne({ where: { repositoryScopeId }, order: { version: 'DESC' } });
  }

  create(input: Partial<ChangeSnapshotEntity>): Promise<ChangeSnapshotEntity> {
    return this.repository.save(this.repository.create(input));
  }
}
