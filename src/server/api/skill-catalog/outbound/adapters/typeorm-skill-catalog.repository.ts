import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ILike, Repository } from 'typeorm';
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

  async search(query: string, limit: number): Promise<SkillCatalogEntryEntity[]> {
    if (!query.trim()) {
      return this.repo.find({ order: { downloadCount: 'DESC' }, take: limit });
    }
    return this.repo.find({
      where: [{ name: ILike(`%${query}%`) }, { description: ILike(`%${query}%`) }],
      order: { downloadCount: 'DESC' },
      take: limit,
    });
  }

  async save(entry: Partial<SkillCatalogEntryEntity>): Promise<SkillCatalogEntryEntity> {
    return this.repo.save(entry);
  }

  async upsertByRef(entry: Partial<SkillCatalogEntryEntity>): Promise<SkillCatalogEntryEntity> {
    const existing = entry.ref ? await this.findByRef(entry.ref) : null;
    if (existing) {
      Object.assign(existing, entry);
      return this.repo.save(existing);
    }
    return this.repo.save(this.repo.create(entry));
  }

  async incrementDownloadCount(id: string): Promise<void> {
    await this.repo.increment({ id }, 'downloadCount', 1);
  }
}
