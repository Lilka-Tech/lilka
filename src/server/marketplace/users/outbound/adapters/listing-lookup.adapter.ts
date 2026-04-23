import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ListingEntity } from '@server/marketplace/listings/domain/entities/listing.entity';
import { ListingLookupContract } from '../../domain/contracts/listing-lookup.contract';

@Injectable()
export class ListingLookupAdapter implements ListingLookupContract {
  constructor(
    @InjectRepository(ListingEntity)
    private readonly listingRepo: Repository<ListingEntity>,
  ) {}

  async countPublishedBySeller(sellerId: string): Promise<number> {
    return this.listingRepo.count({
      where: { sellerId, status: 'published' },
    });
  }
}
