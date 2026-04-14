import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type FindOptionsWhere, Repository } from 'typeorm';
import { ListingEntity } from '../entities/listing.entity';

export interface BrowseListingsFilter {
  type?: ListingEntity['type'];
  page: number;
  limit: number;
}

@Injectable()
export class ListingsRepository {
  constructor(
    @InjectRepository(ListingEntity)
    private readonly repo: Repository<ListingEntity>,
  ) {}

  async findById(id: string): Promise<ListingEntity | null> {
    return this.repo.findOne({ where: { id } });
  }

  async findByIdWithSeller(id: string): Promise<ListingEntity | null> {
    return this.repo.findOne({ where: { id }, relations: ['seller'] });
  }

  async findBySellerId(sellerId: string): Promise<ListingEntity[]> {
    return this.repo.find({ where: { sellerId }, relations: ['seller'] });
  }

  createDraft(data: Partial<ListingEntity>): ListingEntity {
    return this.repo.create(data);
  }

  async save(listing: ListingEntity): Promise<ListingEntity> {
    return this.repo.save(listing);
  }

  async delete(id: string): Promise<void> {
    await this.repo.delete(id);
  }

  async incrementDownloadCount(id: string): Promise<void> {
    await this.repo.increment({ id }, 'downloadCount', 1);
  }

  async browsePublished(
    filter: BrowseListingsFilter,
  ): Promise<{ listings: ListingEntity[]; total: number }> {
    const where: FindOptionsWhere<ListingEntity> = { status: 'published' };
    if (filter.type) where.type = filter.type;
    const [listings, total] = await Promise.all([
      this.repo.find({
        where,
        skip: (filter.page - 1) * filter.limit,
        take: filter.limit,
        relations: ['seller'],
      }),
      this.repo.count({ where }),
    ]);
    return { listings, total };
  }
}
