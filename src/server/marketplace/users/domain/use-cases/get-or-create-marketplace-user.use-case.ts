import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { QueryFailedError } from 'typeorm';
import { MarketplaceUserEntity } from '../entities/marketplace-user.entity';
import { MarketplaceUserRepository } from '../repositories/marketplace-user.repository';

@Injectable()
export class GetOrCreateMarketplaceUserUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly marketplaceUserRepository: MarketplaceUserRepository,
  ) {}

  async execute(
    auth0Id: string,
    displayName: string,
    email: string,
    avatarUrl: string | null,
  ): Promise<MarketplaceUserEntity> {
    this.logger.debug({ auth0Id }, 'Fetching or creating marketplace user');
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
        this.logger.warn({ auth0Id }, 'Concurrent marketplace user insert detected, re-fetching');
        const retry = await this.marketplaceUserRepository.findByAuth0Id(auth0Id);
        if (retry) return retry;
      }
      throw err;
    }
  }
}
