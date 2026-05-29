import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { AppearanceIconMarketplaceContract } from '../contracts/appearance-icon-marketplace.contract';
import { AppearanceIconEntity } from '../entities/appearance-icon.entity';
import { AppearanceIconRepository } from '../repositories/appearance-icon.repository';

@Injectable()
export class PublishMarketplaceAppearanceIconUseCase {
  constructor(
    private readonly marketplace: AppearanceIconMarketplaceContract,
    private readonly iconRepository: AppearanceIconRepository,
    @InjectPinoLogger(PublishMarketplaceAppearanceIconUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(id: UUID): Promise<AppearanceIconEntity> {
    this.logger.info(`Publishing appearance icon ${id} to marketplace`);

    const icon = await this.iconRepository.findAppearanceIconById(id);

    const publishedIcon = await this.marketplace.publish(icon);

    const savedIcon = await this.iconRepository.updateAppearanceIcon(icon.id, {
      marketplaceId: publishedIcon.marketplaceId,
    });

    this.logger.info(`Appearance icon ${savedIcon.id} published to marketplace with marketplaceId ${savedIcon.marketplaceId}`);

    return savedIcon;
  }
}
