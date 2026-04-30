import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { InstalledAppearanceExtension, MarketplaceAppearanceExtension } from '@/server/shared/schemas/appearance-schemas';
import { EnvAdapter } from '@/server/shared/infrastructure/env/env.adapter';
import {
  AppearanceMarketplaceCatalogContract,
  type AppearanceMarketplaceInstallCandidate,
} from '../../domain/contracts/appearance-marketplace-catalog.contract';
import { AppearanceExtensionPackageInstallerContract } from '../../domain/contracts/appearance-extension-package-installer.contract';

interface OpenVsxSearchResult {
  extensions: Array<{
    namespace: string;
    name: string;
    displayName?: string;
    description?: string;
    version: string;
    categories?: string[];
    files?: Record<string, string>;
  }>;
  totalSize: number;
}

@Injectable()
export class OpenVsxAppearanceMarketplaceCatalogAdapter extends AppearanceMarketplaceCatalogContract {
  private cachedExtensions: MarketplaceAppearanceExtension[] | null = null;
  private cacheTimestamp = 0;
  private static readonly CACHE_TTL_MS = 60 * 60 * 1000;

  constructor(
    private readonly env: EnvAdapter,
    private readonly packageInstaller: AppearanceExtensionPackageInstallerContract,
    private readonly logger: PinoLogger,
  ) {
    super();
  }

  async listAppearanceExtensions(): Promise<MarketplaceAppearanceExtension[]> {
    this.logger.info('openVsx.listAppearanceExtensions input={}');

    if (this.cachedExtensions && Date.now() - this.cacheTimestamp < OpenVsxAppearanceMarketplaceCatalogAdapter.CACHE_TTL_MS) {
      this.logger.info(`openVsx.listAppearanceExtensions cached count=${this.cachedExtensions.length}`);
      return this.cachedExtensions;
    }

    try {
      const [iconThemeResults, colorThemeResults] = await Promise.allSettled([
        this.searchOpenVsx('icon-theme'),
        this.searchOpenVsx('color-theme'),
      ]);

      const extensions: MarketplaceAppearanceExtension[] = [];
      const seenIds = new Set<string>();

      for (const result of [iconThemeResults, colorThemeResults]) {
        if (result.status === 'rejected') {
          this.logger.error(`openVsx.listAppearanceExtensions searchError=${result.reason}`);
          continue;
        }
        for (const ext of result.value) {
          if (seenIds.has(ext.id)) continue;
          seenIds.add(ext.id);
          extensions.push(ext);
        }
      }

      this.cachedExtensions = extensions;
      this.cacheTimestamp = Date.now();
      this.logger.info(`openVsx.listAppearanceExtensions completed count=${extensions.length}`);
      return extensions;
    } catch (error) {
      this.logger.error(`openVsx.listAppearanceExtensions error=${error}`);
      return this.cachedExtensions ?? [];
    }
  }

  async findInstallCandidate(id: string): Promise<AppearanceMarketplaceInstallCandidate | null> {
    this.logger.info(`openVsx.findInstallCandidate input=${id}`);

    const extensions = await this.listAppearanceExtensions();
    const extension = extensions.find((ext) => ext.id === id);
    if (!extension) {
      this.logger.info('openVsx.findInstallCandidate completed found=false');
      return null;
    }

    if (!extension.installable) {
      this.logger.info(`openVsx.findInstallCandidate completed installable=false reason=${extension.installUnavailableReason}`);
      return { extension, warnings: [] };
    }

    try {
      const vsixUrl = await this.resolveVsixDownloadUrl(id);
      if (!vsixUrl) {
        this.logger.info('openVsx.findInstallCandidate completed vsixUrl=null');
        return { extension: { ...extension, installable: false, installUnavailableReason: 'VSIX download URL not available' }, warnings: [] };
      }

      const result = await this.packageInstaller.installLocalPackage({ sourcePath: vsixUrl });
      this.logger.info(`openVsx.findInstallCandidate completed installed=true`);
      return {
        extension,
        installedExtension: result.extension,
        warnings: result.warnings,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`openVsx.findInstallCandidate installError=${message}`);
      return {
        extension: { ...extension, installable: false, installUnavailableReason: `Install failed: ${message}` },
        warnings: [`Open VSX install failed: ${message}`],
      };
    }
  }

  private async searchOpenVsx(category: 'icon-theme' | 'color-theme'): Promise<MarketplaceAppearanceExtension[]> {
    const openVsxCategory = category === 'icon-theme' ? 'Icon Themes' : 'Themes';
    const url = `${this.env.openVsxBaseUrl}/-/search?category=${encodeURIComponent(openVsxCategory)}&size=30&sortBy=downloadCount&sortOrder=desc`;

    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(10_000),
    });

    if (!response.ok) {
      throw new Error(`Open VSX search failed: ${response.status} ${response.statusText}`);
    }

    const data = (await response.json()) as OpenVsxSearchResult;
    return data.extensions
      .filter((ext) => this.isVisualExtension(ext.categories))
      .map((ext) => this.toMarketplaceExtension(ext, category));
  }

  private isVisualExtension(categories: string[] | undefined): boolean {
    if (!categories) return false;
    const visual = new Set(['Themes', 'Icon Themes']);
    return categories.some((cat) => visual.has(cat));
  }

  private toMarketplaceExtension(
    ext: OpenVsxSearchResult['extensions'][number],
    primaryCategory: 'icon-theme' | 'color-theme',
  ): MarketplaceAppearanceExtension {
    const categories: MarketplaceAppearanceExtension['categories'] = [];
    const extCategories = ext.categories ?? [];
    if (extCategories.includes('Icon Themes') || primaryCategory === 'icon-theme') categories.push('icon-theme');
    if (extCategories.includes('Themes') || primaryCategory === 'color-theme') categories.push('color-theme');
    if (categories.length === 0) categories.push(primaryCategory);

    return {
      id: `open-vsx.${ext.namespace}.${ext.name}`,
      name: ext.name,
      displayName: ext.displayName ?? ext.name,
      publisher: ext.namespace,
      description: ext.description,
      version: ext.version,
      source: 'open-vsx',
      categories,
      compatible: true,
      installed: false,
      installable: Boolean(ext.files?.download),
      installUnavailableReason: ext.files?.download ? undefined : 'VSIX download not available',
    };
  }

  private async resolveVsixDownloadUrl(id: string): Promise<string | null> {
    const parts = id.replace('open-vsx.', '').split('.');
    if (parts.length < 2) return null;
    const namespace = parts[0];
    const name = parts.slice(1).join('.');
    const url = `${this.env.openVsxBaseUrl}/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}`;

    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(10_000),
    });

    if (!response.ok) return null;
    const data = (await response.json()) as { files?: Record<string, string> };
    return data.files?.download ?? null;
  }
}
