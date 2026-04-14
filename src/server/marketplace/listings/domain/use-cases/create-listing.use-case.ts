import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { CreateListingInput } from '@/server/shared/domain/schemas';
import { ListingEntity } from '../entities/listing.entity';
import { ListingsRepository } from '../repositories/listings.repository';
import { GetListingByIdUseCase } from './get-listing-by-id.use-case';

@Injectable()
export class CreateListingUseCase {
  constructor(
    private readonly listingsRepository: ListingsRepository,
    private readonly getListingByIdUseCase: GetListingByIdUseCase,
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
    return this.getListingByIdUseCase.execute(saved.id);
  }
}
