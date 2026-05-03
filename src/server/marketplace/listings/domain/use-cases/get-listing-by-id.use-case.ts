import { Injectable, NotFoundException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import { Result } from '@/server/shared/types/result-helper.type';
import { ListingEntity } from '../entities/listing.entity';
import { ListingRepository } from '../repositories/listing.repository';

@Injectable()
export class GetListingByIdUseCase {
  constructor(
    private readonly listingsRepository: ListingRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(listingId: string): Promise<Result<ListingEntity>> {
    return ResultHelper.execute(async () => {
      this.logger.debug(`Fetching listing by id: ${listingId}`);
      const listing = await this.listingsRepository.findByIdWithSeller(listingId);
      if (!listing) {
        this.logger.warn(`Listing ${listingId} not found`);
        throw new NotFoundException('Listing not found');
      }
      return listing;
    });
  }
}
