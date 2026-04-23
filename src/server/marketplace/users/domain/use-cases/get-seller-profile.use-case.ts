import { Injectable, NotFoundException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ListingLookupContract } from '../contracts/listing-lookup.contract';
import { MarketplaceUserEntity } from '../entities/marketplace-user.entity';
import { MarketplaceUserRepository } from '../repositories/marketplace-user.repository';

@Injectable()
export class GetSellerProfileUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly marketplaceUserRepository: MarketplaceUserRepository,
    private readonly listingLookup: ListingLookupContract,
  ) {}

  async execute(sellerId: string): Promise<MarketplaceUserEntity & { listingsCount: number }> {
    this.logger.debug({ sellerId }, 'Fetching seller profile');
    const user = await this.marketplaceUserRepository.findById(sellerId);
    if (!user) throw new NotFoundException('Seller not found');
    const listingsCount = await this.listingLookup.countPublishedBySeller(user.id);
    return { ...user, listingsCount };
  }
}
