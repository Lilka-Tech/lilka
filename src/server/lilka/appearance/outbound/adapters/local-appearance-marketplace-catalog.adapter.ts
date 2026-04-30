import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { MarketplaceAppearanceExtension } from '@/server/shared/schemas/appearance-schemas';
import {
  AppearanceMarketplaceCatalogContract,
  type AppearanceMarketplaceInstallCandidate,
} from '../../domain/contracts/appearance-marketplace-catalog.contract';
import { LocalAppearanceCatalogData } from './local-appearance-catalog-data';

@Injectable()
export class LocalAppearanceMarketplaceCatalogAdapter extends AppearanceMarketplaceCatalogContract {
  constructor(private readonly logger: PinoLogger) {
    super();
  }

  async listAppearanceExtensions(): Promise<MarketplaceAppearanceExtension[]> {
    this.logger.info('listAppearanceExtensions input={}');
    this.logger.info(`listAppearanceExtensions completed count=${LocalAppearanceCatalogData.catalog.length}`);
    return LocalAppearanceCatalogData.catalog.map((extension) => ({ ...extension }));
  }

  async findInstallCandidate(id: string): Promise<AppearanceMarketplaceInstallCandidate | null> {
    this.logger.info(`findInstallCandidate input=${id}`);
    const extension = LocalAppearanceCatalogData.catalog.find((item) => item.id === id);
    if (!extension) {
      this.logger.info('findInstallCandidate completed found=false');
      return null;
    }
    const installedExtension = LocalAppearanceCatalogData.installableExtensions.get(extension.id);
    this.logger.info(`findInstallCandidate completed installable=${extension.installable}`);
    return {
      extension: { ...extension },
      installedExtension,
      warnings: [],
    };
  }
}
