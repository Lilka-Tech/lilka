import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { AppearanceThemeMarketplaceContract } from '../contracts/appearance-theme-marketplace.contract';
import { AppearanceThemeEntity } from '../entities/appearance-theme.entity';
import { AppearanceThemeRepository } from '../repositories/appearance-theme.repository';

@Injectable()
export class InstallMarketplaceAppearanceThemeUseCase {
  constructor(
    private readonly marketplace: AppearanceThemeMarketplaceContract,
    private readonly themeRepository: AppearanceThemeRepository,
    @InjectPinoLogger(InstallMarketplaceAppearanceThemeUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(input: { marketplaceId: UUID; activate: boolean }): Promise<AppearanceThemeEntity> {
    this.logger.info(`Installing marketplace appearance theme with id ${input.marketplaceId}`);

    const downloadedAppearanceTheme = (await this.marketplace.download(input.marketplaceId)) as AppearanceThemeEntity & { marketplaceId: UUID };

    const existingTheme = await this.themeRepository.findAppearanceThemeByMarketplaceId(downloadedAppearanceTheme.marketplaceId);

    if (input.activate) await this.themeRepository.deactivateAllAppearanceThemes();

    const payload: AppearanceThemeEntity = {
      ...downloadedAppearanceTheme,
      isActive: input.activate,
    };

    const installedTheme = existingTheme
      ? await this.themeRepository.updateAppearanceTheme(existingTheme.id, payload)
      : await this.themeRepository.createAppearanceTheme(payload);

    this.logger.info(`Marketplace appearance theme installed id=${installedTheme.id}`);

    return installedTheme;
  }
}
