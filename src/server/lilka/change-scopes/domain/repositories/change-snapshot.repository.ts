import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ChangeSnapshotEntity } from '../entities/change-snapshot.entity';

@Injectable()
export class ChangeSnapshotRepository {
  constructor(@InjectRepository(ChangeSnapshotEntity) private readonly repository: Repository<ChangeSnapshotEntity>) {}

  findById(id: string): Promise<ChangeSnapshotEntity | null> {
    return this.repository.findOne({ where: { id } });
  }

  findByScopeAndVersion(scopeId: string, version: number): Promise<ChangeSnapshotEntity | null> {
    return this.repository.findOne({ where: { scopeId, version } });
  }

  findLatestByScopeId(scopeId: string): Promise<ChangeSnapshotEntity | null> {
    return this.repository.findOne({ where: { scopeId }, order: { version: 'DESC' } });
  }

  create(input: Partial<ChangeSnapshotEntity>): Promise<ChangeSnapshotEntity> {
    return this.repository.save(this.repository.create(input));
  }
}
