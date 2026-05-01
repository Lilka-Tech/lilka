import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { MarketplaceAppearanceExtension } from '@/server/shared/schemas/appearance-schemas';
import { AppearanceMarketplaceCatalogContract } from '../../domain/contracts/appearance-marketplace-catalog.contract';
import type { AppearanceMarketplaceInstallCandidate, ListAppearanceMarketplaceExtensionsQuery } from '../../domain/dtos/appearance.dto';
import { LocalAppearanceCatalogData } from './local-appearance-catalog-data';

@Injectable()
export class LocalAppearanceMarketplaceCatalogAdapter implements AppearanceMarketplaceCatalogContract {
  constructor(private readonly logger: PinoLogger) {}

  async listAppearanceExtensions(input?: ListAppearanceMarketplaceExtensionsQuery): Promise<MarketplaceAppearanceExtension[]> {
    this.logger.info('listAppearanceExtensions input={}');
    if (input?.source && input.source !== 'local-catalog') return [];
    const query = input?.query?.trim().toLowerCase();
    const result = LocalAppearanceCatalogData.catalog
      .filter((extension) => {
        if (!query) return true;
        return [extension.displayName, extension.name, extension.publisher, extension.description].filter(Boolean).join(' ').toLowerCase().includes(query);
      })
      .slice(0, input?.limit ?? LocalAppearanceCatalogData.catalog.length)
      .map((extension) => ({ ...extension }));
    this.logger.info(`listAppearanceExtensions completed count=${result.length}`);
    return result;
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
