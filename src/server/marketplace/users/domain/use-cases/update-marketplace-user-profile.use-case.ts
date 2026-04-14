import { Injectable, NotFoundException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { UpdateProfileInput } from '@/server/shared/domain/schemas';
import { MarketplaceUserEntity } from '../entities/marketplace-user.entity';
import { MarketplaceUserRepository } from '../repositories/marketplace-user.repository';

@Injectable()
export class UpdateMarketplaceUserProfileUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly marketplaceUserRepository: MarketplaceUserRepository,
  ) {}

  async execute(auth0Id: string, data: UpdateProfileInput): Promise<MarketplaceUserEntity> {
    this.logger.debug({ auth0Id }, 'Updating marketplace user profile');
    const user = await this.marketplaceUserRepository.findByAuth0Id(auth0Id);
    if (!user) throw new NotFoundException('User not found');
    if (data.displayName !== undefined) user.displayName = data.displayName;
    if (data.bio !== undefined) user.bio = data.bio;
    if (data.avatarUrl !== undefined) user.avatarUrl = data.avatarUrl;
    return this.marketplaceUserRepository.save(user);
  }
}
