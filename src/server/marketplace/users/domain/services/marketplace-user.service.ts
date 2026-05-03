import { Injectable } from '@nestjs/common';
import type { UpdateProfileInput } from '@/server/shared/schemas';
import { MarketplaceUserEntity } from '../entities/marketplace-user.entity';
import { GetOrCreateMarketplaceUserUseCase } from '../use-cases/get-or-create-marketplace-user.use-case';
import { GetSellerProfileUseCase } from '../use-cases/get-seller-profile.use-case';
import { UpdateMarketplaceUserProfileUseCase } from '../use-cases/update-marketplace-user-profile.use-case';

/**
 * Facade that preserves the public surface of the original service.
 * All business logic lives in dedicated use-cases.
 */
@Injectable()
export class MarketplaceUserService {
  constructor(
    private readonly getOrCreateMarketplaceUserUseCase: GetOrCreateMarketplaceUserUseCase,
    private readonly updateMarketplaceUserProfileUseCase: UpdateMarketplaceUserProfileUseCase,
    private readonly getSellerProfileUseCase: GetSellerProfileUseCase,
  ) {}

  async getOrCreateUser(auth0Id: string, displayName: string, email: string, avatarUrl: string | null): Promise<MarketplaceUserEntity> {
    const [user, error] = await this.getOrCreateMarketplaceUserUseCase.execute(auth0Id, displayName, email, avatarUrl);
    if (error) throw error;
    return user as MarketplaceUserEntity;
  }

  async updateProfile(auth0Id: string, data: UpdateProfileInput): Promise<MarketplaceUserEntity> {
    return this.updateMarketplaceUserProfileUseCase.execute(auth0Id, data);
  }

  async getSellerProfile(sellerId: string): Promise<MarketplaceUserEntity & { listingsCount: number }> {
    return this.getSellerProfileUseCase.execute(sellerId);
  }
}
