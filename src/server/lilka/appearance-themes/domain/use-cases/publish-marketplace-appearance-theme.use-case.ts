import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { AppearanceThemeMarketplaceContract } from '../contracts/appearance-theme-marketplace.contract';
import { AppearanceThemeEntity } from '../entities/appearance-theme.entity';
import { AppearanceThemeRepository } from '../repositories/appearance-theme.repository';

@Injectable()
export class PublishMarketplaceAppearanceThemeUseCase {
  constructor(
    private readonly marketplace: AppearanceThemeMarketplaceContract,
    private readonly themeRepository: AppearanceThemeRepository,
    @InjectPinoLogger(PublishMarketplaceAppearanceThemeUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(id: UUID): Promise<AppearanceThemeEntity> {
    this.logger.info(`Publishing appearance theme ${id} to marketplace`);

    const theme = await this.themeRepository.findAppearanceThemeById(id);

    const publishedTheme = await this.marketplace.publish(theme);

    const saved = await this.themeRepository.updateAppearanceTheme(theme.id, { marketplaceId: publishedTheme.marketplaceId });

    this.logger.info(`Appearance theme ${saved.id} published to marketplace id=${saved.marketplaceId}`);

    return saved;
  }
}
