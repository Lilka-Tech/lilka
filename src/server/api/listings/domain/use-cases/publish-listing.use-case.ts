import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { MarketplaceArtifactSchema } from '../../../shared/schemas/marketplace-artifact.schema';
import { ListingEntity } from '../entities/listing.entity';
import { ListingRepository } from '../repositories/listing.repository';
import { GetListingByIdUseCase } from './get-listing-by-id.use-case';

@Injectable()
export class PublishListingUseCase {
  constructor(
    private readonly listingsRepository: ListingRepository,
    private readonly getListingByIdUseCase: GetListingByIdUseCase,
    @InjectPinoLogger(PublishListingUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(sellerId: string, listingId: string): Promise<ListingEntity> {
    this.logger.info(`Publishing listing ${listingId} for seller ${sellerId}`);
    const listing = await this.listingsRepository.findById(listingId);
    if (!listing) {
      this.logger.warn(`Listing ${listingId} not found for publish`);
      throw new NotFoundException('Listing not found');
    }
    if (listing.sellerId !== sellerId) {
      this.logger.warn(`Seller ${sellerId} attempted to publish listing ${listingId} owned by ${listing.sellerId}`);
      throw new ForbiddenException('Forbidden');
    }
    const parseResult = MarketplaceArtifactSchema.safeParse(listing.packageJson);
    if (!parseResult.success) {
      this.logger.warn(`Invalid package for listing ${listingId}: ${parseResult.error.message}`);
      throw new BadRequestException(`Invalid marketplace artifact: ${parseResult.error.message}`);
    }
    if (parseResult.data.type !== listing.type) {
      this.logger.warn(`Type mismatch on listing ${listingId}: package=${parseResult.data.type} listing=${listing.type}`);
      throw new BadRequestException(`Package type "${parseResult.data.type}" does not match listing type "${listing.type}"`);
    }
    listing.status = 'published';
    listing.publishedAt = new Date();
    await this.listingsRepository.save(listing);
    this.logger.info(`Listing ${listingId} published`);
    const [result, error] = await this.getListingByIdUseCase.execute(listing.id);
    if (error) throw error;
    return result as ListingEntity;
  }
}
