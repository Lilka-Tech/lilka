import { createHash } from 'node:crypto';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { SaveAppearanceIconUseCase } from '@/server/lilka/icons/domain/use-cases/save-appearance-icon.use-case';
import { SaveAppearanceThemeUseCase } from '@/server/lilka/themes/domain/use-cases/save-appearance-theme.use-case';
import { MarketplaceInstallationEntity } from '../domain/marketplace-installation.entity';
import type {
  InstallOpenVsxAppearanceInput,
  InstallOpenVsxAppearanceOutput,
  PreviewOpenVsxThemeInput,
  PreviewOpenVsxThemeOutput,
  SearchOpenVsxAppearancesInput,
  SearchOpenVsxAppearancesOutput,
} from '../domain/openvsx-appearance.schema';
import { OpenVsxAppearanceAdapter, type ResolvedOpenVsxTheme } from '../outbound/adapters/openvsx-appearance.adapter';

const THEME_CACHE_TTL_MS = 5 * 60_000;
const MAX_CACHED_THEMES = 16;

@Injectable()
export class OpenVsxAppearanceService {
  private readonly themeCache = new Map<string, { resolved: ResolvedOpenVsxTheme; expiresAt: number }>();

  constructor(
    private readonly openVsx: OpenVsxAppearanceAdapter,
    private readonly saveAppearanceTheme: SaveAppearanceThemeUseCase,
    private readonly saveAppearanceIcon: SaveAppearanceIconUseCase,
    @InjectRepository(MarketplaceInstallationEntity)
    private readonly installations: Repository<MarketplaceInstallationEntity>,
  ) {}

  search(input: SearchOpenVsxAppearancesInput): Promise<SearchOpenVsxAppearancesOutput> {
    return this.openVsx.search(input);
  }

  async previewTheme(input: PreviewOpenVsxThemeInput): Promise<PreviewOpenVsxThemeOutput> {
    const resolved = await this.getResolvedTheme(input.id, input.version);
    if (!resolved) {
      throw new NotFoundException(`Could not load VS Code theme "${input.id}" from Open VSX.`);
    }
    return {
      marketplaceId: resolved.marketplaceId,
      name: resolved.name,
      version: resolved.version,
      tokens: resolved.tokens,
      preview: resolved.preview,
    };
  }

  async install(input: InstallOpenVsxAppearanceInput): Promise<InstallOpenVsxAppearanceOutput> {
    if (input.type === 'theme') {
      const resolved = await this.getResolvedTheme(input.id, input.version);
      if (!resolved) {
        throw new BadRequestException(`Could not download or convert color theme "${input.id}" from Open VSX.`);
      }
      const saved = await this.saveAppearanceTheme.execute({
        marketplaceId: resolved.marketplaceId,
        name: resolved.name,
        description: resolved.description,
        tokens: resolved.tokens,
        background: resolved.background,
        ui: resolved.ui,
        editor: resolved.editor,
        preview: resolved.preview,
        activate: input.activate,
      });
      await this.recordInstallation({
        artifactType: 'theme',
        catalogId: resolved.marketplaceId,
        version: resolved.version,
        digest: computePayloadDigest(resolved.tokens),
        target: { id: saved.id, source: 'open-vsx', extensionId: resolved.extensionId },
      });
      return {
        id: saved.id,
        marketplaceId: resolved.marketplaceId,
        type: 'theme',
        name: resolved.name,
        version: resolved.version,
      };
    }

    const resolved = await this.openVsx.resolveIcon(input.id, input.version);
    if (!resolved) {
      throw new BadRequestException(`Could not download or convert icon theme "${input.id}" from Open VSX.`);
    }
    const saved = await this.saveAppearanceIcon.execute({
      marketplaceId: resolved.marketplaceId,
      name: resolved.name,
      description: resolved.description,
      definition: resolved.definition,
      assets: resolved.assets,
      fallback: resolved.fallback,
      activate: input.activate,
    });
    await this.recordInstallation({
      artifactType: 'iconTheme',
      catalogId: resolved.marketplaceId,
      version: resolved.version,
      digest: computePayloadDigest(resolved.definition),
      target: { id: saved.id, source: 'open-vsx', extensionId: resolved.extensionId },
    });
    return {
      id: saved.id,
      marketplaceId: resolved.marketplaceId,
      type: 'iconTheme',
      name: resolved.name,
      version: resolved.version,
    };
  }

  private async getResolvedTheme(id: string, version?: string): Promise<ResolvedOpenVsxTheme | null> {
    const cacheKey = `${id.trim().toLowerCase()}@${version?.trim() || 'latest'}`;
    const cached = this.themeCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.resolved;
    }

    const resolved = await this.openVsx.resolveTheme(id, version);
    if (!resolved) return null;

    if (this.themeCache.size >= MAX_CACHED_THEMES) {
      const oldest = this.themeCache.keys().next().value;
      if (oldest !== undefined) this.themeCache.delete(oldest);
    }
    this.themeCache.set(cacheKey, { resolved, expiresAt: Date.now() + THEME_CACHE_TTL_MS });
    return resolved;
  }

  private async recordInstallation(input: {
    artifactType: 'theme' | 'iconTheme';
    catalogId: string;
    version: string;
    digest: string;
    target: Record<string, unknown>;
  }): Promise<void> {
    const existing = await this.installations.findOneBy({
      catalog: 'public',
      artifactType: input.artifactType,
      catalogId: input.catalogId,
      projectScope: 'personal',
    });
    await this.installations.save(
      this.installations.create({
        ...(existing ?? {}),
        catalog: 'public',
        artifactType: input.artifactType,
        catalogId: input.catalogId,
        version: input.version,
        digest: input.digest,
        projectScope: 'personal',
        target: input.target,
      }),
    );
  }
}

function computePayloadDigest(payload: Record<string, unknown>): string {
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}
