import { Injectable, NotFoundException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { MarketplaceUserEntity } from '../entities/marketplace-user.entity';
import { MarketplaceUserRepository } from '../repositories/marketplace-user.repository';

@Injectable()
export class GetSellerProfileUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly marketplaceUserRepository: MarketplaceUserRepository,
  ) {}

  async execute(
    sellerId: string,
  ): Promise<MarketplaceUserEntity & { listingsCount: number }> {
    this.logger.debug({ sellerId }, 'Fetching seller profile');
    let user = await this.marketplaceUserRepository.findById(sellerId);
    if (!user) {
      // Fallback: try querying by auth0Id in case an Auth0 sub string was passed
      user = await this.marketplaceUserRepository.findByAuth0Id(sellerId);
    }
    if (!user) throw new NotFoundException('Seller not found');
    const listingsCount = await this.marketplaceUserRepository.countPublishedListingsBySeller(
      user.id,
    );
    return { ...user, listingsCount };
  }
}
