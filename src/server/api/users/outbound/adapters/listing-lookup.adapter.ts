import { Injectable } from '@nestjs/common';
import { CountPublishedListingsBySellerUseCase } from '../../../listings/domain/use-cases/count-published-listings-by-seller.use-case';
import { ListingLookupContract } from '../../domain/contracts/listing-lookup.contract';

@Injectable()
export class ListingLookupAdapter implements ListingLookupContract {
  constructor(private readonly countUseCase: CountPublishedListingsBySellerUseCase) {}

  async countPublishedBySeller(sellerId: string): Promise<number> {
    return this.countUseCase.execute(sellerId);
  }
}
