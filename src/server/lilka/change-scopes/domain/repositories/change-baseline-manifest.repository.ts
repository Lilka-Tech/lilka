import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ChangeBaselineManifestEntity } from '../entities/change-baseline-manifest.entity';

@Injectable()
export class ChangeBaselineManifestRepository {
  constructor(@InjectRepository(ChangeBaselineManifestEntity) private readonly repository: Repository<ChangeBaselineManifestEntity>) {}

  findByScopeId(scopeId: string): Promise<ChangeBaselineManifestEntity | null> {
    return this.repository.findOne({ where: { scopeId } });
  }

  create(input: Partial<ChangeBaselineManifestEntity>): Promise<ChangeBaselineManifestEntity> {
    return this.repository.save(this.repository.create(input));
  }

  async update(id: string, patch: Partial<ChangeBaselineManifestEntity>): Promise<ChangeBaselineManifestEntity | null> {
    await this.repository.update(id, patch);
    return this.repository.findOne({ where: { id } });
  }
}
