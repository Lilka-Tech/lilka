import { Injectable } from '@nestjs/common';
import { ListingRepository } from '@server/marketplace/listings/domain/repositories/listing.repository';
import { ListingLookupContract } from '../../domain/contracts/listing-lookup.contract';

@Injectable()
export class ListingLookupAdapter implements ListingLookupContract {
  constructor(private readonly listingRepo: ListingRepository) {}

  async countPublishedBySeller(sellerId: string): Promise<number> {
    return this.listingRepo.countPublishedBySeller(sellerId);
  }
}
