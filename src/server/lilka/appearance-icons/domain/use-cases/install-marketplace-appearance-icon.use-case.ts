import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { AppearanceIconMarketplaceContract } from '../contracts/appearance-icon-marketplace.contract';
import { AppearanceIconEntity } from '../entities/appearance-icon.entity';
import { AppearanceIconRepository } from '../repositories/appearance-icon.repository';

@Injectable()
export class InstallMarketplaceAppearanceIconUseCase {
  constructor(
    private readonly marketplace: AppearanceIconMarketplaceContract,
    private readonly iconRepository: AppearanceIconRepository,
    @InjectPinoLogger(InstallMarketplaceAppearanceIconUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(input: { marketplaceId: UUID; activate: boolean }): Promise<AppearanceIconEntity> {
    this.logger.info(`Installing marketplace appearance icon ${input.marketplaceId}`);

    const downloadedAppearanceIconTheme = (await this.marketplace.download(input.marketplaceId)) as AppearanceIconEntity & { marketplaceId: UUID };

    const existingIcon = await this.iconRepository.findAppearanceIconByMarketplaceId(downloadedAppearanceIconTheme.marketplaceId);

    if (input.activate) await this.iconRepository.deactivateAllAppearanceIcons();

    const payload: AppearanceIconEntity = {
      ...downloadedAppearanceIconTheme,
      isActive: input.activate,
    };

    const installedIcon = existingIcon
      ? await this.iconRepository.updateAppearanceIcon(existingIcon.id, payload)
      : await this.iconRepository.createAppearanceIcon(payload);

    this.logger.info(`Marketplace appearance icon installed id=${installedIcon.id}`);

    return installedIcon;
  }
}
