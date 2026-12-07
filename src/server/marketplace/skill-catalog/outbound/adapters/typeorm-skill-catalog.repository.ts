import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ILike, Repository } from 'typeorm';
import { arePublishedArtifactsEqual } from '@/server/shared/marketplace/policies/published-artifact-comparison.policy';
import { SkillCatalogEntryEntity } from '../../domain/entities/skill-catalog-entry.entity';
import { SkillCatalogRepository } from '../../domain/repositories/skill-catalog.repository';

@Injectable()
export class TypeOrmSkillCatalogRepository extends SkillCatalogRepository {
  constructor(
    @InjectRepository(SkillCatalogEntryEntity)
    private readonly repo: Repository<SkillCatalogEntryEntity>,
  ) {
    super();
  }

  async findByRef(ref: string): Promise<SkillCatalogEntryEntity | null> {
    return this.repo.findOne({ where: { ref } });
  }

  async search(query: string, limit: number, source?: string): Promise<SkillCatalogEntryEntity[]> {
    const order = { downloadCount: 'DESC', publishedAt: 'DESC', createdAt: 'DESC', id: 'ASC' } as const;
    const statusFilter = source ? { status: 'published', source } : { status: 'published' };
    if (!query.trim()) {
      return this.repo.find({ where: statusFilter, order, take: limit });
    }
    return this.repo.find({
      where: [
        { ...statusFilter, name: ILike(`%${query}%`) },
        { ...statusFilter, description: ILike(`%${query}%`) },
      ],
      order,
      take: limit,
    });
  }

  async countPublishedByPublisherId(publisherId: string): Promise<number> {
    return this.repo.count({ where: { publisherId, status: 'published' } });
  }

  async save(entry: Partial<SkillCatalogEntryEntity>): Promise<SkillCatalogEntryEntity> {
    return this.saveWithPublishedArtifactGuard(entry);
  }

  async upsertByRef(entry: Partial<SkillCatalogEntryEntity>): Promise<SkillCatalogEntryEntity> {
    return this.saveWithPublishedArtifactGuard(entry);
  }

  async incrementDownloadCount(id: string): Promise<void> {
    await this.repo.increment({ id }, 'downloadCount', 1);
  }

  private async saveWithPublishedArtifactGuard(entry: Partial<SkillCatalogEntryEntity>): Promise<SkillCatalogEntryEntity> {
    return this.repo.manager.transaction(async (manager) => {
      const repo = manager.getRepository(SkillCatalogEntryEntity);
      const existing = await this.findExistingForUpdate(repo, entry);
      if (existing) {
        if (existing.status === 'published' && (entry.version === undefined || (existing.version ?? null) === entry.version)) {
          if (entry.files !== undefined && !arePublishedArtifactsEqual(existing.files, entry.files)) {
            throw new ConflictException('Published skill artifact is immutable');
          }
          if (entry.scripts !== undefined && !arePublishedArtifactsEqual(existing.scripts, entry.scripts)) {
            throw new ConflictException('Published skill artifact is immutable');
          }
        }
        return repo.save({ ...existing, ...entry });
      }
      return repo.save(repo.create(entry));
    });
  }

  private async findExistingForUpdate(
    repo: Repository<SkillCatalogEntryEntity>,
    entry: Partial<SkillCatalogEntryEntity>,
  ): Promise<SkillCatalogEntryEntity | null> {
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
