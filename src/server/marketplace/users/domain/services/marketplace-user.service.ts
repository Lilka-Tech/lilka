import { Injectable, NotFoundException } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import type { UpdateProfileInput } from '@/server/shared/domain/schemas';
import { MarketplaceUserEntity } from '../entities/marketplace-user.entity';
import { MarketplaceUserRepository } from '../repositories/marketplace-user.repository';

@Injectable()
export class MarketplaceUserService {
  constructor(private readonly marketplaceUserRepository: MarketplaceUserRepository) {}

  async getOrCreateUser(
    auth0Id: string,
    displayName: string,
    email: string,
    avatarUrl: string | null,
  ): Promise<MarketplaceUserEntity> {
    const existing = await this.marketplaceUserRepository.findByAuth0Id(auth0Id);
    if (existing) return existing;
    try {
      const user = this.marketplaceUserRepository.createDraft({
        auth0Id,
        displayName,
        email,
        avatarUrl,
        bio: null,
      });
      return await this.marketplaceUserRepository.save(user);
    } catch (err) {
      // Race condition: unique(auth0Id) rejects a concurrent insert — re-fetch.
      if (err instanceof QueryFailedError) {
        const retry = await this.marketplaceUserRepository.findByAuth0Id(auth0Id);
        if (retry) return retry;
      }
      throw err;
    }
  }

  async updateProfile(auth0Id: string, data: UpdateProfileInput): Promise<MarketplaceUserEntity> {
    const user = await this.marketplaceUserRepository.findByAuth0Id(auth0Id);
    if (!user) throw new NotFoundException('User not found');
    if (data.displayName !== undefined) user.displayName = data.displayName;
    if (data.bio !== undefined) user.bio = data.bio;
    if (data.avatarUrl !== undefined) user.avatarUrl = data.avatarUrl;
    return this.marketplaceUserRepository.save(user);
  }

  async getSellerProfile(
    sellerId: string,
  ): Promise<MarketplaceUserEntity & { listingsCount: number }> {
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
