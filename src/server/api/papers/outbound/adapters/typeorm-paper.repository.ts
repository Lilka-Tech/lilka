import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type FindOptionsWhere, In, type Repository } from 'typeorm';
import { PaperEntity } from '../../domain/entities/paper.entity';
import { type ListPapersFilter, type NewPaperRecord, PaperRepository } from '../../domain/repositories/paper.repository';

function comparePapers(left: PaperEntity, right: PaperEntity): number {
  if (Boolean(left.featured) !== Boolean(right.featured)) {
    return left.featured ? -1 : 1;
  }
  const leftPublished = left.publishedAt ? new Date(left.publishedAt).getTime() : 0;
  const rightPublished = right.publishedAt ? new Date(right.publishedAt).getTime() : 0;
  if (leftPublished !== rightPublished) {
    return rightPublished - leftPublished;
  }
  const leftCreated = left.createdAt ? new Date(left.createdAt).getTime() : 0;
  const rightCreated = right.createdAt ? new Date(right.createdAt).getTime() : 0;
  return rightCreated - leftCreated;
}

@Injectable()
export class TypeOrmPaperRepository extends PaperRepository {
  constructor(
    @InjectRepository(PaperEntity)
    private readonly repository: Repository<PaperEntity>,
  ) {
    super();
  }

  async list(filter: ListPapersFilter): Promise<PaperEntity[]> {
    const where: FindOptionsWhere<PaperEntity> = {};
    if (!filter.includeDrafts) {
      where.status = 'published';
    }
    if (filter.locale) {
      where.locale = filter.locale;
    }
    if (filter.category) {
      where.category = filter.category;
    }

    const rows = await this.repository.find({ where });
    const filtered = filter.tag ? rows.filter((row) => (row.tags ?? []).some((candidate) => candidate.toLowerCase() === filter.tag?.toLowerCase())) : rows;

    return filtered.sort(comparePapers);
  }

  findBySlug(slug: string): Promise<PaperEntity | null> {
    return this.repository.findOne({ where: { slug } });
  }

  findByTranslationKey(translationKey: string): Promise<PaperEntity[]> {
    return this.repository.find({ where: { translationKey } });
  }

  findByTranslationKeys(translationKeys: string[]): Promise<PaperEntity[]> {
    if (translationKeys.length === 0) return Promise.resolve([]);
    return this.repository.find({ where: { translationKey: In(translationKeys) } });
  }

  create(record: NewPaperRecord): Promise<PaperEntity> {
    const entity = this.repository.create(record);
    return this.repository.save(entity);
  }

  save(entity: PaperEntity): Promise<PaperEntity> {
    return this.repository.save(entity);
  }

  async deleteBySlug(slug: string): Promise<boolean> {
    const result = await this.repository.delete({ slug });
    return (result.affected ?? 0) > 0;
  }
}
