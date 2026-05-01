import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { createTRPCProxyClient, httpLink } from '@trpc/client';
import { PinoLogger } from 'nestjs-pino';
import type { AppRouter } from '@/server/lilka/marketplace-proxy/outbound/trpc/marketplace-server';
import { EnvAdapter } from '@/server/shared/infrastructure/env/env.adapter';
import type { MarketplaceAppearanceExtension } from '@/server/shared/schemas/appearance-schemas';
import { MarketplaceArtifactSchema } from '@/server/shared/schemas/marketplace-artifact-schemas';
import { AppearanceArtifactImporterContract } from '../../domain/contracts/appearance-artifact-importer.contract';
import {
  AppearanceMarketplaceCatalogContract,
  type AppearanceMarketplaceInstallCandidate,
} from '../../domain/contracts/appearance-marketplace-catalog.contract';

@Injectable()
export class LilkaMarketplaceAppearanceCatalogAdapter extends AppearanceMarketplaceCatalogContract {
  private readonly client: ReturnType<typeof createTRPCProxyClient<AppRouter>>;
  private cachedExtensions: MarketplaceAppearanceExtension[] | null = null;
  private cacheTimestamp = 0;
  private static readonly CACHE_TTL_MS = 60 * 60 * 1000;

  constructor(
    private readonly env: EnvAdapter,
    private readonly moduleRef: ModuleRef,
    private readonly logger: PinoLogger,
  ) {
    super();
    this.client = createTRPCProxyClient<AppRouter>({
      links: [httpLink({ url: `${this.env.marketplaceUrl}/trpc` })],
    });
  }

  async listAppearanceExtensions(): Promise<MarketplaceAppearanceExtension[]> {
    this.logger.info('lilkaMarketplace.listAppearanceExtensions input={}');

    if (this.cachedExtensions && Date.now() - this.cacheTimestamp < LilkaMarketplaceAppearanceCatalogAdapter.CACHE_TTL_MS) {
      this.logger.info(`lilkaMarketplace.listAppearanceExtensions cached count=${this.cachedExtensions.length}`);
      return this.cachedExtensions;
    }

    try {
      const result = await this.client.listingRouter.browseListings.query({ page: 1, limit: 50, type: 'theme' });
      const themeListings = result.listings.filter((listing) => listing.type === 'theme' || listing.type === 'iconTheme');

      const extensions: MarketplaceAppearanceExtension[] = themeListings.map((listing) => ({
        id: `lilka-marketplace.${listing.id}`,
        name: listing.id,
        displayName: listing.title,
        publisher: listing.sellerName ?? 'Lilka Community',
        description: listing.description,
        version: '1.0.0',
        source: 'lilka-marketplace' as const,
        categories: [listing.type === 'iconTheme' ? ('icon-theme' as const) : ('color-theme' as const)],
        compatible: true,
        installed: false,
        installable: true,
      }));

      this.cachedExtensions = extensions;
      this.cacheTimestamp = Date.now();
      this.logger.info(`lilkaMarketplace.listAppearanceExtensions completed count=${extensions.length}`);
      return extensions;
    } catch (error) {
      this.logger.error(`lilkaMarketplace.listAppearanceExtensions error=${error}`);
      return this.cachedExtensions ?? [];
    }
  }

  async findInstallCandidate(id: string): Promise<AppearanceMarketplaceInstallCandidate | null> {
    this.logger.info(`lilkaMarketplace.findInstallCandidate input=${id}`);

    const extensions = await this.listAppearanceExtensions();
    const extension = extensions.find((ext) => ext.id === id);
    if (!extension) {
      this.logger.info('lilkaMarketplace.findInstallCandidate completed found=false');
      return null;
    }

    try {
      const listingId = id.replace('lilka-marketplace.', '');
      const artifact = await this.client.listingRouter.downloadPackage.query(listingId);
      const parsed = MarketplaceArtifactSchema.safeParse(artifact);
      if (!parsed.success) {
        this.logger.error(`lilkaMarketplace.findInstallCandidate invalidArtifact=${parsed.error.message}`);
        return { extension: { ...extension, installable: false, installUnavailableReason: 'Invalid artifact' }, warnings: [] };
      }

      if (parsed.data.type === 'theme' || parsed.data.type === 'iconTheme') {
        const artifactImporter = this.moduleRef.get(AppearanceArtifactImporterContract, { strict: false });
        const result = await artifactImporter.importMarketplaceArtifact(parsed.data, listingId);
        this.logger.info(`lilkaMarketplace.findInstallCandidate completed installed=true type=${result.type}`);
        return {
          extension,
          installedExtension: {
            id: extension.id,
            name: extension.name,
            displayName: extension.displayName,
            publisher: extension.publisher,
            version: extension.version ?? '1.0.0',
            source: 'lilka-marketplace',
            iconThemes: [],
            colorThemes: [],
            productIconThemes: [],
            enabled: true,
          },
          warnings: result.warnings,
        };
      }

      this.logger.info(`lilkaMarketplace.findInstallCandidate completed unsupportedType=${parsed.data.type}`);
      return { extension: { ...extension, installable: false, installUnavailableReason: 'Not a visual theme' }, warnings: [] };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`lilkaMarketplace.findInstallCandidate error=${message}`);
      return {
        extension: { ...extension, installable: false, installUnavailableReason: `Install failed: ${message}` },
        warnings: [`Lilka Marketplace install failed: ${message}`],
      };
    }
  }
}
