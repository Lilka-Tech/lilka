import { Injectable } from '@nestjs/common';
import { ListingRepository } from '../repositories/listing.repository';

@Injectable()
export class CountPublishedListingsBySellerUseCase {
  constructor(private readonly listingsRepository: ListingRepository) {}

  async execute(sellerId: string): Promise<number> {
    return this.listingsRepository.countPublishedBySeller(sellerId);
  }
}
