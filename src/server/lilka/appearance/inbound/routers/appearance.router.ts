import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { ResolveIconInputSchema, ResolveIconsInputSchema } from '@/server/shared/schemas/appearance-schemas';
import {
  AppearanceIdInput,
  AppearanceSpaceInput,
  CreateIconThemeInput,
  CreateThemeInput,
  ImportLocalAppearanceExtensionInput,
  type ImportLocalAppearanceExtensionInputType,
  ImportMarketplaceArtifactInput,
  InstallMarketplaceAppearanceExtensionInput,
  type InstallMarketplaceAppearanceExtensionInputType,
  ListMarketplaceAppearanceExtensionsInput,
  type ListMarketplaceAppearanceExtensionsInputType,
  type MarketplaceArtifactInput,
  UpdateAppearanceSettingsInput,
  UpdateIconThemeInput,
  UpdateThemeInput,
  UpdateWorkspacePreferencesInput,
} from '../../domain/dtos/appearance.dto';
import { AppearanceService } from '../../domain/use-cases/appearance.service';
import { AppearanceFormatter } from '../formatters/appearance.formatter';
import { AppearanceResponseDto } from '../response-dtos/appearance.response-dto';

@Router({ alias: 'appearanceRouter' })
export class AppearanceRouter {
  constructor(
    private readonly appearanceService: AppearanceService,
    private readonly formatter: AppearanceFormatter,
  ) {}

  @Query({ output: AppearanceResponseDto.ThemeList })
  async listThemes() {
    const themes = await this.appearanceService.listThemes();
    return themes.map((theme) => this.formatter.toThemeResponse(theme));
  }

  @Query({ output: AppearanceResponseDto.IconThemeList })
  async listIconThemes() {
    const iconThemes = await this.appearanceService.listIconThemes();
    return iconThemes.map((theme) => this.formatter.toIconThemeResponse(theme));
  }

  @Query({ output: AppearanceResponseDto.InstalledAppearanceExtensionList })
  async listInstalledAppearanceExtensions() {
    return this.appearanceService.listInstalledAppearanceExtensions();
  }

  @Query({ input: ListMarketplaceAppearanceExtensionsInput, output: AppearanceResponseDto.MarketplaceAppearanceExtensionList })
  async listMarketplaceAppearanceExtensions(@Input() input: ListMarketplaceAppearanceExtensionsInputType) {
    return this.appearanceService.listMarketplaceAppearanceExtensions(input);
  }

  @Query({ output: AppearanceResponseDto.IconThemeManifestList })
  async listAvailableIconThemes() {
    return this.appearanceService.listAvailableIconThemes();
  }

  @Query({ output: AppearanceResponseDto.ColorThemeManifestList })
  async listAvailableColorThemes() {
    return this.appearanceService.listAvailableColorThemes();
  }

  @Query({ output: AppearanceResponseDto.ProductIconThemeManifestList })
  async listAvailableProductIconThemes() {
    return this.appearanceService.listAvailableProductIconThemes();
  }

  @Query({ output: AppearanceResponseDto.ActiveAppearance })
  async getActiveAppearance() {
    const result = await this.appearanceService.getActiveAppearance();
    return {
      preferences: this.formatter.toPreferencesResponse(result.preferences),
      theme: result.theme ? this.formatter.toThemeResponse(result.theme) : null,
      iconTheme: result.iconTheme ? this.formatter.toIconThemeResponse(result.iconTheme) : null,
    };
  }

  @Mutation({ input: CreateThemeInput, output: AppearanceResponseDto.Theme })
  async createTheme(@Input() input: z.infer<typeof CreateThemeInput>) {
    const theme = await this.appearanceService.createTheme(input);
    return this.formatter.toThemeResponse(theme);
  }

  @Mutation({ input: UpdateThemeInput, output: AppearanceResponseDto.Theme })
  async updateTheme(@Input() input: z.infer<typeof UpdateThemeInput>) {
    const theme = await this.appearanceService.updateTheme(input);
    return this.formatter.toThemeResponse(theme);
  }

  @Mutation({ input: AppearanceIdInput, output: z.object({ success: z.boolean() }) })
  async deleteTheme(@Input() input: { id: string }) {
    return this.appearanceService.deleteTheme(input.id);
  }

  @Mutation({ input: CreateIconThemeInput, output: AppearanceResponseDto.IconTheme })
  async createIconTheme(@Input() input: z.infer<typeof CreateIconThemeInput>) {
    const iconTheme = await this.appearanceService.createIconTheme(input);
    return this.formatter.toIconThemeResponse(iconTheme);
  }

  @Mutation({ input: UpdateIconThemeInput, output: AppearanceResponseDto.IconTheme })
  async updateIconTheme(@Input() input: z.infer<typeof UpdateIconThemeInput>) {
    const iconTheme = await this.appearanceService.updateIconTheme(input);
    return this.formatter.toIconThemeResponse(iconTheme);
  }

  @Mutation({ input: AppearanceIdInput, output: z.object({ success: z.boolean() }) })
  async deleteIconTheme(@Input() input: { id: string }) {
    return this.appearanceService.deleteIconTheme(input.id);
  }

  @Mutation({ input: AppearanceIdInput, output: AppearanceResponseDto.Preferences })
  async applyTheme(@Input() input: { id: string }) {
    const preferences = await this.appearanceService.applyTheme(input.id);
    return this.formatter.toPreferencesResponse(preferences);
  }

  @Mutation({ output: AppearanceResponseDto.Preferences })
  async resetTheme() {
    const preferences = await this.appearanceService.resetTheme();
    return this.formatter.toPreferencesResponse(preferences);
  }

  @Mutation({ input: AppearanceIdInput, output: AppearanceResponseDto.Preferences })
  async applyIconTheme(@Input() input: { id: string }) {
    const preferences = await this.appearanceService.applyIconTheme(input.id);
    return this.formatter.toPreferencesResponse(preferences);
  }

  @Mutation({ output: AppearanceResponseDto.Preferences })
  async resetIconTheme() {
    const preferences = await this.appearanceService.resetIconTheme();
    return this.formatter.toPreferencesResponse(preferences);
  }

  @Query({ output: AppearanceResponseDto.Preferences })
  async getWorkspacePreferences() {
    const { preferences } = await this.appearanceService.getActiveAppearance();
    return this.formatter.toPreferencesResponse(preferences);
  }

  @Mutation({ input: UpdateWorkspacePreferencesInput, output: AppearanceResponseDto.Preferences })
  async updateWorkspacePreferences(@Input() input: z.infer<typeof UpdateWorkspacePreferencesInput>) {
    const preferences = await this.appearanceService.updateWorkspacePreferences(input);
    return this.formatter.toPreferencesResponse(preferences);
  }

  @Query({ output: AppearanceResponseDto.AppearanceSettings })
  async getAppearanceSettings() {
    return this.appearanceService.getAppearanceSettings();
  }

  @Mutation({ input: UpdateAppearanceSettingsInput, output: AppearanceResponseDto.AppearanceSettings })
  async updateAppearanceSettings(@Input() input: z.infer<typeof UpdateAppearanceSettingsInput>) {
    return this.appearanceService.updateAppearanceSettings(input);
  }

  @Mutation({ output: AppearanceResponseDto.AppearanceSettings })
  async resetAppearanceSettings() {
    return this.appearanceService.resetAppearanceSettings();
  }

  @Query({ input: AppearanceSpaceInput, output: AppearanceResponseDto.IconThemeManifest })
  async getEffectiveIconThemeForSpace(@Input() input: z.infer<typeof AppearanceSpaceInput>) {
    return this.appearanceService.getEffectiveIconThemeForSpace(input.space);
  }

  @Query({ output: AppearanceResponseDto.ResolvedColorTheme })
  async getEffectiveColorTheme() {
    return this.appearanceService.getEffectiveColorTheme();
  }

  @Query({ output: AppearanceResponseDto.ProductIconThemeManifest })
  async getEffectiveProductIconTheme() {
    return this.appearanceService.getEffectiveProductIconTheme();
  }

  @Query({ input: ResolveIconInputSchema, output: AppearanceResponseDto.ResolvedIcon })
  async resolveIcon(@Input() input: z.infer<typeof ResolveIconInputSchema>) {
    return this.appearanceService.resolveIcon(input);
  }

  @Query({ input: ResolveIconsInputSchema, output: AppearanceResponseDto.ResolvedIconList })
  async resolveIcons(@Input() input: z.infer<typeof ResolveIconsInputSchema>) {
    return this.appearanceService.resolveIcons(input);
  }

  @Query({ input: AppearanceIdInput, output: AppearanceResponseDto.ThemeArtifact })
  async exportTheme(@Input() input: { id: string }) {
    return this.appearanceService.exportTheme(input.id);
  }

  @Query({ input: AppearanceIdInput, output: AppearanceResponseDto.IconThemeArtifact })
  async exportIconTheme(@Input() input: { id: string }) {
    return this.appearanceService.exportIconTheme(input.id);
  }

  @Mutation({ input: ImportMarketplaceArtifactInput, output: AppearanceResponseDto.ImportMarketplaceArtifact })
  async importMarketplaceArtifact(@Input() input: MarketplaceArtifactInput) {
    return this.appearanceService.importMarketplaceArtifact(input);
  }

  @Mutation({ input: ImportLocalAppearanceExtensionInput, output: AppearanceResponseDto.ImportLocalAppearanceExtension })
  async importLocalAppearanceExtension(@Input() input: ImportLocalAppearanceExtensionInputType) {
    return this.appearanceService.importLocalAppearanceExtension(input);
  }

  @Mutation({ input: InstallMarketplaceAppearanceExtensionInput, output: AppearanceResponseDto.InstallMarketplaceAppearanceExtension })
  async installMarketplaceAppearanceExtension(@Input() input: InstallMarketplaceAppearanceExtensionInputType) {
    return this.appearanceService.installMarketplaceAppearanceExtension(input);
  }
}
