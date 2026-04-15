import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ListingEntity } from '../entities/listing.entity';
import { ListingsRepository } from '../repositories/listings.repository';
import { GetListingByIdUseCase } from './get-listing-by-id.use-case';
import { LilkaPackageSchema } from '@/server/lilka/packages/domain/dtos/package.dto';

@Injectable()
export class PublishListingUseCase {
  constructor(
    private readonly listingsRepository: ListingsRepository,
    private readonly getListingByIdUseCase: GetListingByIdUseCase,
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
      this.logger.warn(
        `Seller ${sellerId} attempted to publish listing ${listingId} owned by ${listing.sellerId}`,
      );
      throw new ForbiddenException('Forbidden');
    }
    const parseResult = LilkaPackageSchema.safeParse(listing.packageJson);
    if (!parseResult.success) {
      this.logger.warn(`Invalid package for listing ${listingId}: ${parseResult.error.message}`);
      throw new BadRequestException(`Invalid package: ${parseResult.error.message}`);
    }
    if (parseResult.data.type !== listing.type) {
      this.logger.warn(
        `Type mismatch on listing ${listingId}: package=${parseResult.data.type} listing=${listing.type}`,
      );
      throw new BadRequestException(
        `Package type "${parseResult.data.type}" does not match listing type "${listing.type}"`,
      );
    }
    listing.status = 'published';
    listing.publishedAt = new Date();
    await this.listingsRepository.save(listing);
    this.logger.info(`Listing ${listingId} published`);
    return this.getListingByIdUseCase.execute(listing.id);
  }
}
