import type { PinoLogger } from 'nestjs-pino';
import type { MarketplaceAppearanceExtension } from '@/server/shared/schemas/appearance-schemas';
import { AppearanceMarketplaceCatalogContract } from '../../domain/contracts/appearance-marketplace-catalog.contract';
import type { AppearanceMarketplaceInstallCandidate, ListAppearanceMarketplaceExtensionsQuery } from '../../domain/dtos/appearance.dto';

export class CompositeAppearanceMarketplaceCatalogAdapter implements AppearanceMarketplaceCatalogContract {
  private readonly sources: AppearanceMarketplaceCatalogContract[];

  constructor(
    sources: AppearanceMarketplaceCatalogContract[],
    private readonly logger: PinoLogger,
  ) {
    this.sources = sources;
  }

  async listAppearanceExtensions(input?: ListAppearanceMarketplaceExtensionsQuery): Promise<MarketplaceAppearanceExtension[]> {
    this.logger.info(`listAppearanceExtensions input={}`);
    const results = await Promise.allSettled(this.sources.map((source) => source.listAppearanceExtensions(input)));
    const extensions: MarketplaceAppearanceExtension[] = [];
    const seenIds = new Set<string>();

    for (const result of results) {
      if (result.status === 'rejected') {
        this.logger.error(`listAppearanceExtensions sourceError=${result.reason}`);
        continue;
      }
      for (const extension of result.value) {
        if (seenIds.has(extension.id)) continue;
        seenIds.add(extension.id);
        extensions.push(extension);
      }
    }

    this.logger.info(`listAppearanceExtensions completed count=${extensions.length}`);
    return extensions;
  }

  async findInstallCandidate(id: string): Promise<AppearanceMarketplaceInstallCandidate | null> {
    this.logger.info(`findInstallCandidate input=${id}`);
    for (const source of this.sources) {
      try {
        const candidate = await source.findInstallCandidate(id);
        if (candidate) {
          this.logger.info(`findInstallCandidate completed found=true`);
          return candidate;
        }
      } catch (error) {
        this.logger.error(`findInstallCandidate sourceError=${error}`);
      }
    }
    this.logger.info('findInstallCandidate completed found=false');
    return null;
  }
}
