import { Injectable } from '@nestjs/common';
import type { MarketplaceAppearanceThemeResponse } from '../dtos/marketplace-appearance.dto';
import { MarketplaceAppearanceRepository } from '../repositories/marketplace-appearance.repository';
import { PublishAppearanceThemeUseCase } from './publish-appearance-theme.use-case';

@Injectable()
export class GetAppearanceThemeUseCase {
  constructor(
    private readonly appearanceRepository: MarketplaceAppearanceRepository,
    private readonly publishAppearanceThemeUseCase: PublishAppearanceThemeUseCase,
  ) {}

  async execute(marketplaceId: string): Promise<MarketplaceAppearanceThemeResponse> {
    const theme = await this.appearanceRepository.getThemeByMarketplaceId(marketplaceId);
    return this.publishAppearanceThemeUseCase.toResponse(theme);
  }
}
