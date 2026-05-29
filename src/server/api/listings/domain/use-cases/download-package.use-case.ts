import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { MarketplaceArtifact } from '../../../shared/schemas/marketplace-artifact.schema';
import { PackageArtifactAccessContract } from '../contracts/package-artifact-access.contract';
import { ListingRepository } from '../repositories/listing.repository';

@Injectable()
export class DownloadPackageUseCase {
  constructor(
    private readonly listingsRepository: ListingRepository,
    private readonly packageArtifactAccess: PackageArtifactAccessContract,
    @InjectPinoLogger(DownloadPackageUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(listingId: string, userId: string | null = null): Promise<MarketplaceArtifact> {
    this.logger.info(`Downloading package for listing ${listingId}`);
    const listing = await this.listingsRepository.findById(listingId);
    if (!listing) {
      this.logger.warn(`Listing ${listingId} not found for download`);
      throw new NotFoundException('Listing not found');
    }
    this.packageArtifactAccess.authorize(listing, userId);
    const artifact = this.packageArtifactAccess.readArtifact(listing);
    await this.listingsRepository.incrementDownloadCount(listingId);
    return artifact;
  }
}
