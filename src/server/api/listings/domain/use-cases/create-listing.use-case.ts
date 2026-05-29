import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { CreateListingInput } from '../dtos/listing.dto';
import { ListingEntity } from '../entities/listing.entity';
import { ListingRepository } from '../repositories/listing.repository';
import { GetListingByIdUseCase } from './get-listing-by-id.use-case';

@Injectable()
export class CreateListingUseCase {
  constructor(
    private readonly listingsRepository: ListingRepository,
    private readonly getListingByIdUseCase: GetListingByIdUseCase,
    @InjectPinoLogger(CreateListingUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(sellerId: string, data: CreateListingInput): Promise<ListingEntity> {
    this.logger.info(`Creating listing for seller ${sellerId} (type=${data.type})`);
    const draft = this.listingsRepository.createDraft({
      sellerId,
      type: data.type,
      title: data.title,
      description: data.description,
      tags: data.tags ?? [],
      price: data.price ?? 0,
      currency: data.currency ?? 'usd',
      packageJson: data.packageJson,
      status: 'draft',
    });
    const saved = await this.listingsRepository.save(draft);
    this.logger.info(`Listing ${saved.id} created as draft`);
    const [listing, error] = await this.getListingByIdUseCase.execute(saved.id);
    if (error) throw error;
    return listing as ListingEntity;
  }
}
