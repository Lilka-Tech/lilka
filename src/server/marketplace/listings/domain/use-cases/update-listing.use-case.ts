import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { UpdateListingInput } from '@/server/shared/domain/schemas';
import { ListingEntity } from '../entities/listing.entity';
import { ListingsRepository } from '../repositories/listings.repository';
import { GetListingByIdUseCase } from './get-listing-by-id.use-case';

@Injectable()
export class UpdateListingUseCase {
  constructor(
    private readonly listingsRepository: ListingsRepository,
    private readonly getListingByIdUseCase: GetListingByIdUseCase,
    private readonly logger: PinoLogger,
  ) {}

  async execute(sellerId: string, data: UpdateListingInput): Promise<ListingEntity> {
    this.logger.info(`Updating listing ${data.id} for seller ${sellerId}`);
    const listing = await this.listingsRepository.findById(data.id);
    if (!listing) {
      this.logger.warn(`Listing ${data.id} not found for update`);
      throw new NotFoundException('Listing not found');
    }
    if (listing.sellerId !== sellerId) {
      this.logger.warn(
        `Seller ${sellerId} attempted to update listing ${data.id} owned by ${listing.sellerId}`,
      );
      throw new ForbiddenException('Forbidden');
    }
    if (data.title !== undefined) listing.title = data.title;
    if (data.description !== undefined) listing.description = data.description;
    if (data.tags !== undefined) listing.tags = data.tags;
    if (data.price !== undefined) listing.price = data.price;
    if (data.packageJson !== undefined) listing.packageJson = data.packageJson;
    await this.listingsRepository.save(listing);
    this.logger.info(`Listing ${listing.id} updated`);
    return this.getListingByIdUseCase.execute(listing.id);
  }
}
