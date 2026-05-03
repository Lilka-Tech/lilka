import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { EnvAdapter } from '@/server/shared/infrastructure/env/env.adapter';
import type { InstalledAppearanceExtension, MarketplaceAppearanceExtension } from '@/server/shared/schemas/appearance-schemas';
import { AppearanceExtensionPackageInstallerContract } from '../../domain/contracts/appearance-extension-package-installer.contract';
import { AppearanceMarketplaceCatalogContract } from '../../domain/contracts/appearance-marketplace-catalog.contract';
import type { AppearanceMarketplaceInstallCandidate, ListAppearanceMarketplaceExtensionsQuery } from '../../domain/dtos/appearance.dto';
import { type VsCodeExtensionManifest, VsCodeExtensionManifestSchema } from '../types/vscode-extension-manifest.type';

interface OpenVsxExtensionSummary {
  namespace: string;
  name: string;
  displayName?: string;
  description?: string;
  version: string;
  categories?: string[] | null;
  files?: Record<string, string>;
  downloadCount?: number;
  timestamp?: string;
}

interface OpenVsxSearchResult {
  extensions: OpenVsxExtensionSummary[];
  totalSize: number;
}

function openVsxContentFileUrl(namespace: string, name: string, version: string, fileName: string): string {
  return `https://openvsx.eclipsecontent.org/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}/${encodeURIComponent(version)}/${fileName
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/')}`;
}

function openVsxKnownFiles(namespace: string, name: string, version: string): Record<string, string> {
  return {
    manifest: openVsxContentFileUrl(namespace, name, version, 'package.json'),
    download: openVsxContentFileUrl(namespace, name, version, `${namespace}.${name}-${version}.vsix`),
  };
}

@Injectable()
export class OpenVsxAppearanceMarketplaceCatalogAdapter implements AppearanceMarketplaceCatalogContract {
  private readonly cachedExtensions = new Map<string, { timestamp: number; extensions: MarketplaceAppearanceExtension[] }>();
  private readonly cachedInstallCandidates = new Map<string, { extension: MarketplaceAppearanceExtension; vsixUrl?: string }>();
  private static readonly CACHE_TTL_MS = 60 * 60 * 1000;
  private static readonly KNOWN_VISUAL_EXTENSIONS: OpenVsxExtensionSummary[] = [
    {
      namespace: 'dracula-theme',
      name: 'theme-dracula',
      displayName: 'Dracula Theme Official',
      description: 'The official Dracula theme for VS Code.',
      version: '2.25.1',
      categories: ['Themes'],
      files: openVsxKnownFiles('dracula-theme', 'theme-dracula', '2.25.1'),
    },
    {
      namespace: 'miguelsolorio',
      name: 'symbols',
      displayName: 'Symbols',
      description: 'A simple file icon theme for VS Code.',
      version: '0.0.25',
      categories: ['Themes'],
      files: openVsxKnownFiles('miguelsolorio', 'symbols', '0.0.25'),
    },
    {
      namespace: 'Catppuccin',
      name: 'catppuccin-vsc',
      displayName: 'Catppuccin for VSCode',
      description: 'Soothing pastel color themes for VS Code.',
      version: '3.17.0',
      categories: ['Themes'],
      files: openVsxKnownFiles('Catppuccin', 'catppuccin-vsc', '3.17.0'),
    },
    {
      namespace: 'GitHub',
      name: 'github-vscode-theme',
      displayName: 'GitHub Theme',
      description: 'GitHub color themes for VS Code.',
      version: '6.3.5',
      categories: ['Themes'],
      files: openVsxKnownFiles('GitHub', 'github-vscode-theme', '6.3.5'),
    },
    {
      namespace: 'enkia',
      name: 'tokyo-night',
      displayName: 'Tokyo Night',
      description: 'A clean theme inspired by the lights of Downtown Tokyo.',
      version: '1.1.1',
      categories: ['Themes'],
      files: openVsxKnownFiles('enkia', 'tokyo-night', '1.1.1'),
    },
    {
      namespace: 'teabyii',
      name: 'ayu',
      displayName: 'Ayu',
      description: 'Bright VS Code themes in dark, light and mirage variants.',
      version: '1.0.4',
      categories: ['Themes'],
      files: openVsxKnownFiles('teabyii', 'ayu', '1.0.4'),
    },
    {
      namespace: 'sdras',
      name: 'night-owl',
      displayName: 'Night Owl',
      description: 'A VS Code theme designed for focused night work.',
      version: '2.1.1',
      categories: ['Themes'],
      files: openVsxKnownFiles('sdras', 'night-owl', '2.1.1'),
    },
    {
      namespace: 'akamud',
      name: 'vscode-theme-onedark',
      displayName: 'Atom One Dark Theme',
      description: 'One Dark color theme based on Atom.',
      version: '2.3.0',
      categories: ['Themes'],
      files: openVsxKnownFiles('akamud', 'vscode-theme-onedark', '2.3.0'),
    },
    {
      namespace: 'PKief',
      name: 'material-icon-theme',
      displayName: 'Material Icon Theme',
      description: 'Material Design icons for Visual Studio Code.',
      version: '5.29.0',
      categories: ['Themes'],
      files: openVsxKnownFiles('PKief', 'material-icon-theme', '5.29.0'),
    },
    {
      namespace: 'vscode-icons-team',
      name: 'vscode-icons',
      displayName: 'vscode-icons',
      description: 'File and folder icons for Visual Studio Code.',
      version: '12.14.0',
      categories: ['Themes'],
      files: openVsxKnownFiles('vscode-icons-team', 'vscode-icons', '12.14.0'),
    },
    {
      namespace: 'Catppuccin',
      name: 'catppuccin-vsc-icons',
      displayName: 'Catppuccin Icons for VSCode',
      description: 'Pastel file icon themes for VS Code.',
      version: '1.24.0',
      categories: ['Themes'],
      files: openVsxKnownFiles('Catppuccin', 'catppuccin-vsc-icons', '1.24.0'),
    },
    {
      namespace: 'miguelsolorio',
      name: 'fluent-icons',
      displayName: 'Fluent Icons',
      description: 'Fluent product icons for Visual Studio Code.',
      version: '0.0.19',
      categories: ['Themes'],
      files: openVsxKnownFiles('miguelsolorio', 'fluent-icons', '0.0.19'),
    },
  ];

  constructor(
    private readonly env: EnvAdapter,
    private readonly packageInstaller: AppearanceExtensionPackageInstallerContract,
    private readonly logger: PinoLogger,
  ) {}

  async listAppearanceExtensions(input: ListAppearanceMarketplaceExtensionsQuery = {}): Promise<MarketplaceAppearanceExtension[]> {
    this.logger.info(`openVsx.listAppearanceExtensions input=${input.query ?? ''}:${input.filter ?? 'all'}`);
    if (input.source && input.source !== 'open-vsx') return [];

    const cacheKey = JSON.stringify({ query: input.query ?? '', limit: input.limit ?? 24 });
    const cached = this.cachedExtensions.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < OpenVsxAppearanceMarketplaceCatalogAdapter.CACHE_TTL_MS) {
      this.logger.info(`openVsx.listAppearanceExtensions cached count=${cached.extensions.length}`);
      return cached.extensions;
    }

    try {
      const extensions = input.query ? await this.searchByQuery(input.query, input.limit ?? 24) : await this.searchFeatured(input.limit ?? 24);
      this.cachedExtensions.set(cacheKey, { timestamp: Date.now(), extensions });
      this.logger.info(`openVsx.listAppearanceExtensions completed count=${extensions.length}`);
      return extensions;
    } catch (error) {
      this.logger.error(`openVsx.listAppearanceExtensions error=${error}`);
      const fallbackExtensions = await this.listKnownVisualExtensions(input.query, input.limit ?? 24);
      if (fallbackExtensions.length) {
        this.cachedExtensions.set(cacheKey, { timestamp: Date.now(), extensions: fallbackExtensions });
        this.logger.info(`openVsx.listAppearanceExtensions fallback count=${fallbackExtensions.length}`);
        return fallbackExtensions;
      }
      return cached?.extensions ?? [];
    }
  }

  async findInstallCandidate(id: string): Promise<AppearanceMarketplaceInstallCandidate | null> {
    this.logger.info(`openVsx.findInstallCandidate input=${id}`);
    const coordinates = this.parseOpenVsxId(id);
    if (!coordinates) {
      this.logger.info('openVsx.findInstallCandidate completed found=false');
      return null;
    }

    try {
      const candidate = this.cachedInstallCandidates.get(id) ?? (await this.findVisualExtensionByCoordinates(coordinates.namespace, coordinates.name));
      if (!candidate) {
        this.logger.info('openVsx.findInstallCandidate completed visual=false');
        return null;
      }

      if (!candidate.extension.installable || !candidate.vsixUrl) {
        this.logger.info(`openVsx.findInstallCandidate completed installable=false reason=${candidate.extension.installUnavailableReason}`);
        return { extension: candidate.extension, warnings: [] };
      }

      const result = await this.packageInstaller.installLocalPackage({ sourcePath: candidate.vsixUrl, source: 'remote' });
      this.logger.info('openVsx.findInstallCandidate completed installed=true');
      return {
        extension: candidate.extension,
        installedExtension: this.toOpenVsxInstalledExtension(result.extension, candidate.extension),
        warnings: result.warnings,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`openVsx.findInstallCandidate installError=${message}`);
      return {
        extension: {
          id,
          name: coordinates.name,
          displayName: coordinates.name,
          publisher: coordinates.namespace,
          source: 'open-vsx',
          categories: ['color-theme'],
          compatible: true,
          installed: false,
          installable: false,
          installUnavailableReason: `Install failed: ${message}`,
        },
        warnings: [`Open VSX install failed: ${message}`],
      };
    }
  }

  private async searchByQuery(query: string, limit: number): Promise<MarketplaceAppearanceExtension[]> {
    const knownExtensions = await this.listKnownVisualExtensions(query, limit);
    const searchResult = await this.searchOpenVsx({ query, size: limit });
    const extensions = await this.toVisualExtensions(searchResult.extensions, limit);
    const knownWithFreshMetadata = knownExtensions.map((extension) => extensions.find((candidate) => candidate.id === extension.id) ?? extension);
    return this.dedupeMarketplaceExtensions([...knownWithFreshMetadata, ...extensions]).slice(0, limit);
  }

  private async searchFeatured(limit: number): Promise<MarketplaceAppearanceExtension[]> {
    const [themeResults, iconResults] = await Promise.allSettled([
      this.searchOpenVsx({ category: 'Themes', size: limit }),
      this.searchOpenVsx({ category: 'Icon Themes', size: limit }),
    ]);
    const summaries: OpenVsxExtensionSummary[] = [];
    for (const result of [themeResults, iconResults]) {
      if (result.status === 'rejected') {
        this.logger.error(`openVsx.searchFeatured searchError=${result.reason}`);
        continue;
      }
      summaries.push(...result.value.extensions);
    }
    const extensions = await this.toVisualExtensions(summaries, limit);
    const knownExtensions = await this.listKnownVisualExtensions(undefined, limit);
    return this.dedupeMarketplaceExtensions([...extensions, ...knownExtensions]).slice(0, limit);
  }

  private async toVisualExtensions(summaries: OpenVsxExtensionSummary[], limit: number): Promise<MarketplaceAppearanceExtension[]> {
    const seen = new Set<string>();
    const uniqueSummaries = summaries.filter((summary) => {
      const id = this.openVsxId(summary.namespace, summary.name);
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });

    const loaded = await Promise.allSettled(uniqueSummaries.map((summary) => this.loadVisualExtension(summary.namespace, summary.name, summary)));
    const extensions: MarketplaceAppearanceExtension[] = [];
    for (const result of loaded) {
      if (result.status === 'rejected') {
        this.logger.error(`openVsx.toVisualExtensions loadError=${result.reason}`);
        continue;
      }
      if (result.value) {
        extensions.push(result.value.extension);
        this.cachedInstallCandidates.set(result.value.extension.id, result.value);
      }
      if (extensions.length >= limit) break;
    }
    return extensions;
  }

  private async findVisualExtensionByCoordinates(
    namespace: string,
    name: string,
  ): Promise<{ extension: MarketplaceAppearanceExtension; vsixUrl?: string } | null> {
    const knownSummary = this.findKnownVisualExtension(namespace, name);
    if (knownSummary) return this.loadVisualExtension(namespace, name, knownSummary);
    try {
      const searchResult = await this.searchOpenVsx({ query: name, size: 10 });
      const summary = searchResult.extensions.find((extension) => extension.namespace === namespace && extension.name === name);
      if (summary) return this.loadVisualExtension(namespace, name, summary);
    } catch (error) {
      this.logger.error(`openVsx.findVisualExtensionByCoordinates searchError=${error}`);
    }
    return this.loadVisualExtension(namespace, name);
  }

  private async loadVisualExtension(
    namespace: string,
    name: string,
    summary?: OpenVsxExtensionSummary,
  ): Promise<{ extension: MarketplaceAppearanceExtension; vsixUrl?: string } | null> {
    const detail = summary ?? (await this.fetchExtensionDetail(namespace, name));
    const manifest = await this.fetchExtensionManifest(detail);
    const categories = this.categoriesFromManifest(manifest);
    if (categories.length === 0) return null;

    const vsixUrl = this.toOpenVsxContentFileUrl(detail.files?.download) ?? detail.files?.download ?? summary?.files?.download;
    return {
      extension: {
        id: this.openVsxId(namespace, name),
        name,
        displayName: detail.displayName ?? summary?.displayName ?? manifest.displayName ?? name,
        publisher: namespace,
        description: detail.description ?? summary?.description,
        version: detail.version ?? summary?.version ?? manifest.version,
        source: 'open-vsx',
        categories,
        downloadCount: detail.downloadCount ?? summary?.downloadCount,
        publishedAt: detail.timestamp ?? summary?.timestamp,
        compatible: true,
        installed: false,
        installable: Boolean(vsixUrl),
        installUnavailableReason: vsixUrl ? undefined : 'VSIX download not available',
      },
      vsixUrl,
    };
  }

  private async searchOpenVsx(options: { query?: string; category?: string; size: number }): Promise<OpenVsxSearchResult> {
    const url = new URL(`${this.env.openVsxBaseUrl.replace(/\/$/, '')}/-/search`);
    url.searchParams.set('size', String(options.size));
    url.searchParams.set('sortBy', 'downloadCount');
    url.searchParams.set('sortOrder', 'desc');
    if (options.query) url.searchParams.set('query', options.query);
    if (options.category) url.searchParams.set('category', options.category);
    return this.fetchJson<OpenVsxSearchResult>(url.toString());
  }

  private fetchExtensionDetail(namespace: string, name: string): Promise<OpenVsxExtensionSummary> {
    const url = `${this.env.openVsxBaseUrl.replace(/\/$/, '')}/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}`;
    return this.fetchJson<OpenVsxExtensionSummary>(url);
  }

  private async fetchExtensionManifest(detail: OpenVsxExtensionSummary): Promise<VsCodeExtensionManifest> {
    const apiPackageJsonUrl = `${this.env.openVsxBaseUrl.replace(/\/$/, '')}/${encodeURIComponent(detail.namespace)}/${encodeURIComponent(
      detail.name,
    )}/${encodeURIComponent(detail.version)}/file/package.json`;
    const manifestUrls = [
      this.toOpenVsxContentFileUrl(detail.files?.manifest),
      this.openVsxContentFileUrl(detail.namespace, detail.name, detail.version, 'package.json'),
      detail.files?.manifest,
      apiPackageJsonUrl,
    ].filter((url): url is string => Boolean(url));
    let lastError: unknown = null;
    for (const manifestUrl of manifestUrls) {
      try {
        const parsed = VsCodeExtensionManifestSchema.safeParse(await this.fetchJson<unknown>(manifestUrl));
        if (!parsed.success) throw new Error(`Open VSX manifest is not a supported VS Code extension manifest: ${detail.namespace}.${detail.name}`);
        return parsed.data;
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError instanceof Error ? lastError : new Error(`Open VSX manifest could not be loaded: ${detail.namespace}.${detail.name}`);
  }

  private categoriesFromManifest(manifest: VsCodeExtensionManifest): MarketplaceAppearanceExtension['categories'] {
    const categories: MarketplaceAppearanceExtension['categories'] = [];
    if (manifest.contributes?.iconThemes?.length) categories.push('icon-theme');
    if (manifest.contributes?.themes?.length) categories.push('color-theme');
    if (manifest.contributes?.productIconThemes?.length) categories.push('product-icon-theme');
    return categories;
  }

  private listKnownVisualExtensions(query: string | undefined, limit: number): Promise<MarketplaceAppearanceExtension[]> {
    const normalizedQuery = query?.trim().toLowerCase() ?? '';
    const summaries = OpenVsxAppearanceMarketplaceCatalogAdapter.KNOWN_VISUAL_EXTENSIONS.filter((extension) => {
      if (!normalizedQuery) return true;
      const haystack = [extension.namespace, extension.name, extension.displayName, extension.description].filter(Boolean).join(' ').toLowerCase();
      return haystack.includes(normalizedQuery);
    });
    return this.toVisualExtensions(summaries, limit);
  }

  private findKnownVisualExtension(namespace: string, name: string): OpenVsxExtensionSummary | undefined {
    return OpenVsxAppearanceMarketplaceCatalogAdapter.KNOWN_VISUAL_EXTENSIONS.find((extension) => extension.namespace === namespace && extension.name === name);
  }

  private dedupeMarketplaceExtensions(extensions: MarketplaceAppearanceExtension[]): MarketplaceAppearanceExtension[] {
    const seen = new Set<string>();
    return extensions.filter((extension) => {
      if (seen.has(extension.id)) return false;
      seen.add(extension.id);
      return true;
    });
  }

  private toOpenVsxInstalledExtension(
    installedExtension: InstalledAppearanceExtension,
    marketplaceExtension: MarketplaceAppearanceExtension,
  ): InstalledAppearanceExtension {
    return {
      ...installedExtension,
      id: marketplaceExtension.id,
      publisher: marketplaceExtension.publisher,
      name: marketplaceExtension.name,
      version: marketplaceExtension.version,
      displayName: marketplaceExtension.displayName,
      source: 'open-vsx',
      iconThemes: installedExtension.iconThemes.map((theme) => ({ ...theme, sourceExtensionId: marketplaceExtension.id })),
      colorThemes: installedExtension.colorThemes.map((theme) => ({ ...theme, sourceExtensionId: marketplaceExtension.id })),
      productIconThemes: installedExtension.productIconThemes?.map((theme) => ({ ...theme, sourceExtensionId: marketplaceExtension.id })) ?? [],
      enabled: true,
    };
  }

  private async fetchJson<T>(url: string): Promise<T> {
    let lastError: unknown = null;
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const response = await fetch(url, {
          headers: { accept: 'application/json', 'user-agent': 'Lilka/0.0.1 appearance-marketplace' },
          signal: AbortSignal.timeout(10_000),
        });

        if (!response.ok) throw new Error(`Open VSX request failed: ${response.status} ${response.statusText}`);
        return (await response.json()) as T;
      } catch (error) {
        lastError = error;
        if (attempt === 2) break;
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }

  private parseOpenVsxId(id: string): { namespace: string; name: string } | null {
    if (!id.startsWith('open-vsx.')) return null;
    const parts = id.replace('open-vsx.', '').split('.');
    if (parts.length < 2) return null;
    return { namespace: parts[0], name: parts.slice(1).join('.') };
  }

  private openVsxId(namespace: string, name: string): string {
    return `open-vsx.${namespace}.${name}`;
  }

  private toOpenVsxContentFileUrl(value: string | undefined): string | null {
    if (!value) return null;
    try {
      const url = new URL(value);
      const match = /^\/api\/([^/]+)\/([^/]+)\/([^/]+)\/file\/(.+)$/.exec(url.pathname);
      if (!match) return null;
      return this.openVsxContentFileUrl(match[1], match[2], match[3], decodeURIComponent(match[4]));
    } catch {
      return null;
    }
  }

  private openVsxContentFileUrl(namespace: string, name: string, version: string, fileName: string): string {
    return openVsxContentFileUrl(namespace, name, version, fileName);
  }
}
