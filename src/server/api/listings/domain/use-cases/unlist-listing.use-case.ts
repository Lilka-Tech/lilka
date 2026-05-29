import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ListingEntity } from '../entities/listing.entity';
import { ListingRepository } from '../repositories/listing.repository';
import { GetListingByIdUseCase } from './get-listing-by-id.use-case';

@Injectable()
export class UnlistListingUseCase {
  constructor(
    private readonly listingsRepository: ListingRepository,
    private readonly getListingByIdUseCase: GetListingByIdUseCase,
    @InjectPinoLogger(UnlistListingUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(sellerId: string, listingId: string): Promise<ListingEntity> {
    this.logger.info(`Unlisting listing ${listingId} for seller ${sellerId}`);
    const listing = await this.listingsRepository.findById(listingId);
    if (!listing) {
      this.logger.warn(`Listing ${listingId} not found for unlist`);
      throw new NotFoundException('Listing not found');
    }
    if (listing.sellerId !== sellerId) {
      this.logger.warn(`Seller ${sellerId} attempted to unlist listing ${listingId} owned by ${listing.sellerId}`);
      throw new ForbiddenException('Forbidden');
    }
    listing.status = 'unlisted';
    await this.listingsRepository.save(listing);
    this.logger.info(`Listing ${listingId} unlisted`);
    const [result, error] = await this.getListingByIdUseCase.execute(listing.id);
    if (error) throw error;
    return result as ListingEntity;
  }
}
