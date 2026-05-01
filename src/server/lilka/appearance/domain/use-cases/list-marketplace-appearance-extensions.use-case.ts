import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type {
  MarketplaceAppearanceExtension,
  MarketplaceAppearanceExtensionFilter,
  MarketplaceAppearanceExtensionSource,
} from '@/server/shared/schemas/appearance-schemas';
import { AppearanceMarketplaceCatalogContract } from '../contracts/appearance-marketplace-catalog.contract';
import type { ListMarketplaceAppearanceExtensionsInputType } from '../dtos/appearance.dto';
import { ListInstalledAppearanceExtensionsUseCase } from './list-installed-appearance-extensions.use-case';

@Injectable()
export class ListMarketplaceAppearanceExtensionsUseCase {
  constructor(
    private readonly marketplaceCatalog: AppearanceMarketplaceCatalogContract,
    private readonly listInstalledAppearanceExtensionsUseCase: ListInstalledAppearanceExtensionsUseCase,
    private readonly logger: PinoLogger,
  ) {}

  async execute(input: ListMarketplaceAppearanceExtensionsInputType = { filter: 'all', limit: 24 }): Promise<MarketplaceAppearanceExtension[]> {
    const filter = input.filter ?? 'all';
    this.logger.info(`listMarketplaceAppearanceExtensionsUseCase input=${filter}:${input.query ?? ''}:${input.source ?? ''}`);
    const limit = input.limit ?? 24;
    const installedIds = new Set((await this.listInstalledAppearanceExtensionsUseCase.execute()).map((extension) => extension.id));
    const catalogExtensions = await this.marketplaceCatalog.listAppearanceExtensions(input);
    const result = catalogExtensions
      .map((extension) => this.withInstallState(extension, installedIds))
      .filter((extension) => this.matchesMarketplaceFilter(extension, filter))
      .filter((extension) => this.matchesMarketplaceSource(extension, input.source))
      .filter((extension) => this.matchesMarketplaceQuery(extension, input.query))
      .slice(0, limit);
    this.logger.info(`listMarketplaceAppearanceExtensionsUseCase completed count=${result.length}`);
    return result;
  }

  private withInstallState(extension: MarketplaceAppearanceExtension, installedIds: Set<string>): MarketplaceAppearanceExtension {
    const installed = installedIds.has(extension.id);
    return {
      ...extension,
      installed,
      installable: installed ? false : extension.installable,
      installUnavailableReason: installed ? undefined : extension.installUnavailableReason,
    };
  }

  private matchesMarketplaceFilter(extension: MarketplaceAppearanceExtension, filter: MarketplaceAppearanceExtensionFilter | undefined): boolean {
    if (!filter || filter === 'all') return true;
    if (filter === 'installed') return extension.installed;
    if (filter === 'compatible') return extension.compatible;
    return extension.categories.includes(filter);
  }

  private matchesMarketplaceSource(extension: MarketplaceAppearanceExtension, source: MarketplaceAppearanceExtensionSource | undefined): boolean {
    return !source || extension.source === source;
  }

  private matchesMarketplaceQuery(extension: MarketplaceAppearanceExtension, query: string | undefined): boolean {
    if (!query) return true;
    const normalizedQuery = query.trim().toLowerCase();
    const haystack = [extension.displayName, extension.name, extension.publisher, extension.description].filter(Boolean).join(' ').toLowerCase();
    return haystack.includes(normalizedQuery);
  }
}
