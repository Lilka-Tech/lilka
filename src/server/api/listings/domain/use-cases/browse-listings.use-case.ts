import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { BrowseListingsInput } from '../dtos/listing.dto';
import { ListingEntity } from '../entities/listing.entity';
import { ListingRepository } from '../repositories/listing.repository';

@Injectable()
export class BrowseListingsUseCase {
  constructor(
    private readonly listingsRepository: ListingRepository,
    @InjectPinoLogger(BrowseListingsUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(input: BrowseListingsInput): Promise<{ listings: ListingEntity[]; total: number; page: number }> {
    const page = input.page ?? 1;
    const limit = input.limit ?? 20;
    this.logger.debug(`Browsing listings page=${page} limit=${limit} type=${input.type ?? 'any'}`);
    const { listings, total } = await this.listingsRepository.browsePublished({
      type: input.type,
      page,
      limit,
    });
    return { listings, total, page };
  }
}
