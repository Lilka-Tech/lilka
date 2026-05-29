import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ListingEntity } from '../entities/listing.entity';
import { ListingRepository } from '../repositories/listing.repository';

@Injectable()
export class GetMyListingsUseCase {
  constructor(
    private readonly listingsRepository: ListingRepository,
    @InjectPinoLogger(GetMyListingsUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(sellerId: string): Promise<ListingEntity[]> {
    this.logger.debug(`Fetching listings for seller ${sellerId}`);
    return this.listingsRepository.findBySellerId(sellerId);
  }
}
