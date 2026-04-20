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

  async execute(sellerId: string): Promise<MarketplaceUserEntity & { listingsCount: number }> {
    this.logger.debug({ sellerId }, 'Fetching seller profile');
    const user = await this.marketplaceUserRepository.findById(sellerId);
    if (!user) {
    }
    if (!user) throw new NotFoundException('Seller not found');
    const listingsCount = await this.marketplaceUserRepository.countPublishedListingsBySeller(user.id);
    return { ...user, listingsCount };
  }
}
