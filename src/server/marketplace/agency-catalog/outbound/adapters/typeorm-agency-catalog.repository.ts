import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type FindOptionsWhere, Repository } from 'typeorm';
import { arePublishedArtifactsEqual } from '@/server/shared/marketplace/policies/published-artifact-comparison.policy';
import { AgencyCatalogEntryEntity } from '../../domain/entities/agency-catalog-entry.entity';
import { AgencyCatalogRepository } from '../../domain/repositories/agency-catalog.repository';

@Injectable()
export class TypeOrmAgencyCatalogRepository extends AgencyCatalogRepository {
  constructor(
    @InjectRepository(AgencyCatalogEntryEntity)
    private readonly repo: Repository<AgencyCatalogEntryEntity>,
  ) {
    super();
  }

  async findById(id: string): Promise<AgencyCatalogEntryEntity | null> {
    return this.repo.findOne({ where: { id } });
  }

  async findByRef(ref: string): Promise<AgencyCatalogEntryEntity | null> {
    return this.repo.findOne({ where: { ref } });
  }

  async findByPublisherId(publisherId: string): Promise<AgencyCatalogEntryEntity[]> {
    return this.repo.find({ where: { publisherId } });
  }

  async browse(filter: { type?: string; page: number; limit: number }): Promise<{ entries: AgencyCatalogEntryEntity[]; total: number }> {
    const where: FindOptionsWhere<AgencyCatalogEntryEntity> = { status: 'published' };
    if (filter.type) where.type = filter.type;
    const [entries, total] = await Promise.all([
      this.repo.find({
        where,
        order: { publishedAt: 'DESC', createdAt: 'DESC', id: 'ASC' },
        skip: (filter.page - 1) * filter.limit,
        take: filter.limit,
      }),
      this.repo.count({ where }),
    ]);
    return { entries, total };
  }

  async countPublishedByPublisherId(publisherId: string): Promise<number> {
    return this.repo.count({ where: { publisherId, status: 'published' } });
  }

  async save(entry: Partial<AgencyCatalogEntryEntity>): Promise<AgencyCatalogEntryEntity> {
    return this.repo.manager.transaction(async (manager) => {
      const repo = manager.getRepository(AgencyCatalogEntryEntity);
      const existing = await this.findExistingForUpdate(repo, entry);
      if (existing) {
        if (
          existing.status === 'published' &&
          (entry.version === undefined || (existing.version ?? null) === entry.version) &&
          entry.packageJson !== undefined &&
          !arePublishedArtifactsEqual(existing.packageJson, entry.packageJson)
        ) {
          throw new ConflictException('Published package artifact is immutable');
        }
        return repo.save({ ...existing, ...entry });
      }
      return repo.save(repo.create(entry));
    });
  }

  async delete(id: string): Promise<void> {
    await this.repo.delete(id);
  }

  async incrementDownloadCount(id: string): Promise<void> {
    await this.repo.increment({ id }, 'downloadCount', 1);
  }

  private async findExistingForUpdate(
    repo: Repository<AgencyCatalogEntryEntity>,
    entry: Partial<AgencyCatalogEntryEntity>,
  ): Promise<AgencyCatalogEntryEntity | null> {
    if (entry.id) {
      const existing = await repo.findOne({ where: { id: entry.id } });
      if (existing) return existing;
    }
    if (entry.ref) {
      return repo.findOne({ where: { ref: entry.ref } });
    }
    return null;
  }
}
