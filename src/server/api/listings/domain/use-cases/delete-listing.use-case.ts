import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ListingRepository } from '../repositories/listing.repository';

@Injectable()
export class DeleteListingUseCase {
  constructor(
    private readonly listingsRepository: ListingRepository,
    @InjectPinoLogger(DeleteListingUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(sellerId: string, listingId: string): Promise<void> {
    this.logger.info(`Deleting listing ${listingId} for seller ${sellerId}`);
    const listing = await this.listingsRepository.findById(listingId);
    if (!listing) {
      this.logger.warn(`Listing ${listingId} not found for delete`);
      throw new NotFoundException('Listing not found');
    }
    if (listing.sellerId !== sellerId) {
      this.logger.warn(`Seller ${sellerId} attempted to delete listing ${listingId} owned by ${listing.sellerId}`);
      throw new ForbiddenException('Forbidden');
    }
    if (listing.status === 'published') {
      this.logger.warn(`Refusing to delete published listing ${listingId}`);
      throw new BadRequestException('Cannot delete a published listing. Unlist it first.');
    }
    await this.listingsRepository.delete(listingId);
    this.logger.info(`Listing ${listingId} deleted`);
  }
}
