import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type FindOptionsWhere, Repository } from 'typeorm';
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
      this.repo.find({ where, order: { publishedAt: 'DESC' }, skip: (filter.page - 1) * filter.limit, take: filter.limit }),
      this.repo.count({ where }),
    ]);
    return { entries, total };
  }

  async save(entry: Partial<AgencyCatalogEntryEntity>): Promise<AgencyCatalogEntryEntity> {
    if (entry.ref) {
      const existing = await this.findByRef(entry.ref);
      if (existing) return this.repo.save({ ...existing, ...entry });
    }
    return this.repo.save(this.repo.create(entry));
  }

  async delete(id: string): Promise<void> {
    await this.repo.delete(id);
  }

  async incrementDownloadCount(id: string): Promise<void> {
    await this.repo.increment({ id }, 'downloadCount', 1);
  }
}
