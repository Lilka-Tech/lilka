import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ChangeScopeRepositoryEntity } from '../entities/change-scope-repository.entity';

@Injectable()
export class ChangeScopeRepositoryRepository {
  constructor(@InjectRepository(ChangeScopeRepositoryEntity) private readonly repository: Repository<ChangeScopeRepositoryEntity>) {}

  findById(id: string): Promise<ChangeScopeRepositoryEntity | null> {
    return this.repository.findOne({ where: { id } });
  }

  findByScopeId(scopeId: string): Promise<ChangeScopeRepositoryEntity[]> {
    return this.repository.find({ where: { scopeId }, order: { repositoryRelativePath: 'ASC' } });
  }

  findByScopeAndRepository(scopeId: string, repositoryId: string): Promise<ChangeScopeRepositoryEntity | null> {
    return this.repository.findOne({ where: { scopeId, repositoryId } });
  }

  create(input: Partial<ChangeScopeRepositoryEntity>): Promise<ChangeScopeRepositoryEntity> {
    return this.repository.save(this.repository.create(input));
  }

  async update(id: string, patch: Partial<ChangeScopeRepositoryEntity>): Promise<ChangeScopeRepositoryEntity | null> {
    await this.repository.update(id, patch);
    return this.findById(id);
  }

  async recordFilesystemChange(id: string, patch: Partial<ChangeScopeRepositoryEntity>): Promise<ChangeScopeRepositoryEntity | null> {
    await this.repository.manager.transaction(async (manager) => {
      await manager.increment(ChangeScopeRepositoryEntity, { id }, 'changeVersion', 1);
      await manager.update(ChangeScopeRepositoryEntity, { id }, patch);
    });
    return this.findById(id);
  }
}
