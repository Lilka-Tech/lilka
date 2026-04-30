import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { AppearanceIconThemeInput, AppearanceThemeInput, AppearanceWorkspacePreferencesInput, MarketplaceArtifactInput } from '../dtos/appearance.dto';
import { AppearanceRepository } from '../repositories/appearance.repository';

@Injectable()
export class AppearanceService {
  constructor(
    private readonly repository: AppearanceRepository,
    private readonly logger: PinoLogger,
  ) {}

  async listThemes() {
    return this.repository.listThemes();
  }

  async listIconThemes() {
    return this.repository.listIconThemes();
  }

  async getActiveAppearance() {
    const preferences = await this.repository.getOrCreatePreferences();
    const theme = preferences.activeThemeId ? await this.repository.findThemeById(preferences.activeThemeId) : null;
    const iconTheme = preferences.activeIconThemeId ? await this.repository.findIconThemeById(preferences.activeIconThemeId) : null;
    return { preferences, theme, iconTheme };
  }

  async createTheme(data: AppearanceThemeInput & { sourceListingId?: string | null; apply?: boolean }) {
    this.logger.info(`createTheme input=${data.name}`);
    const theme = await this.repository.saveTheme(
      this.repository.createTheme({
        name: data.name,
        description: data.description,
        semver: data.semver,
        modeHint: data.modeHint,
        tokens: data.tokens,
        preview: data.preview ?? null,
        sourceListingId: data.sourceListingId ?? null,
      }),
    );
    if (data.apply) await this.applyTheme(theme.id);
    this.logger.info(`createTheme completed id=${theme.id}`);
    return theme;
  }

  async updateTheme(data: Partial<AppearanceThemeInput> & { id: string; sourceListingId?: string | null; apply?: boolean }) {
    const theme = await this.repository.findThemeById(data.id);
    if (!theme) throw new NotFoundException('Theme not found');
    Object.assign(theme, {
      name: data.name ?? theme.name,
      description: data.description ?? theme.description,
      semver: data.semver ?? theme.semver,
      modeHint: data.modeHint ?? theme.modeHint,
      tokens: data.tokens ?? theme.tokens,
      preview: data.preview ?? theme.preview,
      sourceListingId: data.sourceListingId ?? theme.sourceListingId,
    });
    const saved = await this.repository.saveTheme(theme);
    if (data.apply) await this.applyTheme(saved.id);
    return saved;
  }

  async deleteTheme(id: string) {
    const preferences = await this.repository.getOrCreatePreferences();
    if (preferences.activeThemeId === id) {
      preferences.activeThemeId = null;
      await this.repository.savePreferences(preferences);
    }
    return { success: await this.repository.deleteTheme(id) };
  }

  async createIconTheme(data: AppearanceIconThemeInput & { sourceListingId?: string | null; apply?: boolean }) {
    this.logger.info(`createIconTheme input=${data.name}`);
    const iconTheme = await this.repository.saveIconTheme(
      this.repository.createIconTheme({
        name: data.name,
        description: data.description,
        semver: data.semver,
        fileIcons: data.fileIcons,
        folderIcons: data.folderIcons,
        fallback: data.fallback,
        sourceListingId: data.sourceListingId ?? null,
      }),
    );
    if (data.apply) await this.applyIconTheme(iconTheme.id);
    this.logger.info(`createIconTheme completed id=${iconTheme.id}`);
    return iconTheme;
  }

  async updateIconTheme(data: Partial<AppearanceIconThemeInput> & { id: string; sourceListingId?: string | null; apply?: boolean }) {
    const iconTheme = await this.repository.findIconThemeById(data.id);
    if (!iconTheme) throw new NotFoundException('Icon theme not found');
    Object.assign(iconTheme, {
      name: data.name ?? iconTheme.name,
      description: data.description ?? iconTheme.description,
      semver: data.semver ?? iconTheme.semver,
      fileIcons: data.fileIcons ?? iconTheme.fileIcons,
      folderIcons: data.folderIcons ?? iconTheme.folderIcons,
      fallback: data.fallback ?? iconTheme.fallback,
      sourceListingId: data.sourceListingId ?? iconTheme.sourceListingId,
    });
    const saved = await this.repository.saveIconTheme(iconTheme);
    if (data.apply) await this.applyIconTheme(saved.id);
    return saved;
  }

  async deleteIconTheme(id: string) {
    const preferences = await this.repository.getOrCreatePreferences();
    if (preferences.activeIconThemeId === id) {
      preferences.activeIconThemeId = null;
      await this.repository.savePreferences(preferences);
    }
    return { success: await this.repository.deleteIconTheme(id) };
  }

  async applyTheme(id: string) {
    const theme = await this.repository.findThemeById(id);
    if (!theme) throw new NotFoundException('Theme not found');
    const preferences = await this.repository.getOrCreatePreferences();
    preferences.activeThemeId = id;
    return this.repository.savePreferences(preferences);
  }

  async resetTheme() {
    const preferences = await this.repository.getOrCreatePreferences();
    preferences.activeThemeId = null;
    return this.repository.savePreferences(preferences);
  }

  async applyIconTheme(id: string) {
    const iconTheme = await this.repository.findIconThemeById(id);
    if (!iconTheme) throw new NotFoundException('Icon theme not found');
    const preferences = await this.repository.getOrCreatePreferences();
    preferences.activeIconThemeId = id;
    return this.repository.savePreferences(preferences);
  }

  async resetIconTheme() {
    const preferences = await this.repository.getOrCreatePreferences();
    preferences.activeIconThemeId = null;
    return this.repository.savePreferences(preferences);
  }

  async updateWorkspacePreferences(data: Partial<AppearanceWorkspacePreferencesInput>) {
    const preferences = await this.repository.getOrCreatePreferences();
    Object.assign(preferences, data);
    return this.repository.savePreferences(preferences);
  }

  async exportTheme(id: string) {
    const theme = await this.repository.findThemeById(id);
    if (!theme) throw new NotFoundException('Theme not found');
    return {
      manifestVersion: '1.0' as const,
      type: 'theme' as const,
      name: theme.name,
      description: theme.description,
      semver: theme.semver,
      modeHint: theme.modeHint,
      tokens: theme.tokens,
      preview: theme.preview ?? undefined,
    };
  }

  async exportIconTheme(id: string) {
    const iconTheme = await this.repository.findIconThemeById(id);
    if (!iconTheme) throw new NotFoundException('Icon theme not found');
    return {
      manifestVersion: '1.0' as const,
      type: 'iconTheme' as const,
      name: iconTheme.name,
      description: iconTheme.description,
      semver: iconTheme.semver,
      fileIcons: iconTheme.fileIcons,
      folderIcons: iconTheme.folderIcons,
      fallback: iconTheme.fallback,
    };
  }

  async importMarketplaceArtifact(artifact: MarketplaceArtifactInput, sourceListingId?: string | null) {
    if (artifact.type === 'theme') {
      const theme = await this.createTheme({ ...artifact, sourceListingId, apply: true });
      return { type: 'theme' as const, id: theme.id, warnings: [] };
    }
    if (artifact.type === 'iconTheme') {
      const iconTheme = await this.createIconTheme({ ...artifact, sourceListingId, apply: true });
      return { type: 'iconTheme' as const, id: iconTheme.id, warnings: [] };
    }
    throw new BadRequestException(`Unsupported appearance artifact type: ${artifact.type}`);
  }
}
