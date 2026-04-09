import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { UpdateProfileInput } from '@/server/shared/schemas';
import { MarketplaceUserEntity } from '../entities/marketplace-user.entity';
import { ListingEntity } from '../../../listings/domain/entities/listing.entity';

@Injectable()
export class MarketplaceUserService {
  constructor(
    @InjectRepository(MarketplaceUserEntity)
    private readonly userRepository: Repository<MarketplaceUserEntity>,
    @InjectRepository(ListingEntity)
    private readonly listingRepository: Repository<ListingEntity>,
  ) {}

  async getOrCreateUser(
    auth0Id: string,
    displayName: string,
    email: string,
    avatarUrl: string | null,
  ): Promise<MarketplaceUserEntity> {
    const existing = await this.userRepository.findOne({ where: { auth0Id } });
    if (existing) return existing;
    const user = this.userRepository.create({ auth0Id, displayName, email, avatarUrl, bio: null });
    return this.userRepository.save(user);
  }

  async updateProfile(auth0Id: string, data: UpdateProfileInput): Promise<MarketplaceUserEntity> {
    const user = await this.userRepository.findOne({ where: { auth0Id } });
    if (!user) throw new NotFoundException('User not found');
    if (data.displayName !== undefined) user.displayName = data.displayName;
    if (data.bio !== undefined) user.bio = data.bio;
    if (data.avatarUrl !== undefined) user.avatarUrl = data.avatarUrl;
    return this.userRepository.save(user);
  }

  async getSellerProfile(
    sellerId: string,
  ): Promise<MarketplaceUserEntity & { listingsCount: number }> {
    let user = await this.userRepository.findOne({ where: { id: sellerId } });
    if (!user) {
      // Fallback: try querying by auth0Id in case an Auth0 sub string was passed
      user = await this.userRepository.findOne({ where: { auth0Id: sellerId } });
    }
    if (!user) throw new NotFoundException('Seller not found');
    const listingsCount = await this.listingRepository.count({
      where: { sellerId: user.id, status: 'published' },
    });
    return { ...user, listingsCount };
  }
}
