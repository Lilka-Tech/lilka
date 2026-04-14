import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ListingEntity } from '../entities/listing.entity';
import { ListingsRepository } from '../repositories/listings.repository';

@Injectable()
export class GetMyListingsUseCase {
  constructor(
    private readonly listingsRepository: ListingsRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(sellerId: string): Promise<ListingEntity[]> {
    this.logger.debug(`Fetching listings for seller ${sellerId}`);
    return this.listingsRepository.findBySellerId(sellerId);
  }
}
