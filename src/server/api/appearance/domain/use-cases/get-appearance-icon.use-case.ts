import { Injectable } from '@nestjs/common';
import type { MarketplaceAppearanceIconResponse } from '../dtos/marketplace-appearance.dto';
import { MarketplaceAppearanceRepository } from '../repositories/marketplace-appearance.repository';
import { PublishAppearanceIconUseCase } from './publish-appearance-icon.use-case';

@Injectable()
export class GetAppearanceIconUseCase {
  constructor(
    private readonly appearanceRepository: MarketplaceAppearanceRepository,
    private readonly publishAppearanceIconUseCase: PublishAppearanceIconUseCase,
  ) {}

  async execute(marketplaceId: string): Promise<MarketplaceAppearanceIconResponse> {
    const icon = await this.appearanceRepository.getIconByMarketplaceId(marketplaceId);
    return this.publishAppearanceIconUseCase.toResponse(icon);
  }
}
