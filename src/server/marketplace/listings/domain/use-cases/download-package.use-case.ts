import { Injectable, NotFoundException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { MarketplaceArtifact } from '@/server/shared/schemas/marketplace-artifact-schemas';
import { ListingRepository } from '../repositories/listing.repository';

@Injectable()
export class DownloadPackageUseCase {
  constructor(
    private readonly listingsRepository: ListingRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(listingId: string): Promise<MarketplaceArtifact> {
    this.logger.info(`Downloading package for listing ${listingId}`);
    const listing = await this.listingsRepository.findById(listingId);
    if (!listing) {
      this.logger.warn(`Listing ${listingId} not found for download`);
      throw new NotFoundException('Listing not found');
    }
    await this.listingsRepository.incrementDownloadCount(listingId);
    return listing.packageJson as MarketplaceArtifact;
  }
}
