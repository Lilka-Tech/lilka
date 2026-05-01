import { Injectable } from '@nestjs/common';
import type {
  AppearanceSettings,
  AppearanceSpace,
  ColorThemeManifest,
  IconThemeManifest,
  InstalledAppearanceExtension,
  MarketplaceAppearanceExtension,
  ProductIconThemeManifest,
  ResolvedColorTheme,
  ResolvedIcon,
  ResolveIconInput,
  ResolveIconsInput,
} from '@/server/shared/schemas/appearance-schemas';
import { AppearanceArtifactImporterContract } from '../contracts/appearance-artifact-importer.contract';
import { AppearanceIconResolverContract } from '../contracts/appearance-icon-resolver.contract';
import { AppearanceRegistryContract } from '../contracts/appearance-registry.contract';
import { AppearanceResolverContract } from '../contracts/appearance-resolver.contract';
import type {
  AppearanceActiveResult,
  AppearanceIconThemeInput,
  AppearanceThemeInput,
  AppearanceWorkspacePreferencesInput,
  ImportLocalAppearanceExtensionInputType,
  ImportLocalAppearanceExtensionResult,
  ImportMarketplaceArtifactResult,
  InstallMarketplaceAppearanceExtensionInputType,
  ListMarketplaceAppearanceExtensionsInputType,
  MarketplaceArtifactInput,
  UpdateAppearanceSettingsInputType,
} from '../dtos/appearance.dto';
import type { AppearanceIconThemeEntity } from '../entities/appearance-icon-theme.entity';
import type { AppearancePreferenceEntity } from '../entities/appearance-preference.entity';
import type { AppearanceThemeEntity } from '../entities/appearance-theme.entity';
import { ApplyIconThemeUseCase } from './apply-icon-theme.use-case';
import { ApplyThemeUseCase } from './apply-theme.use-case';
import { CreateIconThemeUseCase } from './create-icon-theme.use-case';
import { CreateThemeUseCase } from './create-theme.use-case';
import { DeleteIconThemeUseCase } from './delete-icon-theme.use-case';
import { DeleteThemeUseCase } from './delete-theme.use-case';
import { ExportIconThemeUseCase } from './export-icon-theme.use-case';
import { ExportThemeUseCase } from './export-theme.use-case';
import { GetActiveAppearanceUseCase } from './get-active-appearance.use-case';
import { GetAppearanceSettingsUseCase } from './get-appearance-settings.use-case';
import { GetEffectiveColorThemeUseCase } from './get-effective-color-theme.use-case';
import { GetEffectiveIconThemeForSpaceUseCase } from './get-effective-icon-theme-for-space.use-case';
import { GetEffectiveProductIconThemeUseCase } from './get-effective-product-icon-theme.use-case';
import { ImportLocalAppearanceExtensionUseCase } from './import-local-appearance-extension.use-case';
import { ImportMarketplaceArtifactUseCase } from './import-marketplace-artifact.use-case';
import { InstallMarketplaceAppearanceExtensionUseCase } from './install-marketplace-appearance-extension.use-case';
import { ListAvailableColorThemesUseCase } from './list-available-color-themes.use-case';
import { ListAvailableIconThemesUseCase } from './list-available-icon-themes.use-case';
import { ListAvailableProductIconThemesUseCase } from './list-available-product-icon-themes.use-case';
import { ListIconThemesUseCase } from './list-icon-themes.use-case';
import { ListInstalledAppearanceExtensionsUseCase } from './list-installed-appearance-extensions.use-case';
import { ListMarketplaceAppearanceExtensionsUseCase } from './list-marketplace-appearance-extensions.use-case';
import { ListThemesUseCase } from './list-themes.use-case';
import { ResetAppearanceSettingsUseCase } from './reset-appearance-settings.use-case';
import { ResetIconThemeUseCase } from './reset-icon-theme.use-case';
import { ResetThemeUseCase } from './reset-theme.use-case';
import { ResolveIconUseCase } from './resolve-icon.use-case';
import { ResolveIconsUseCase } from './resolve-icons.use-case';
import { UpdateAppearanceSettingsUseCase } from './update-appearance-settings.use-case';
import { UpdateIconThemeUseCase } from './update-icon-theme.use-case';
import { UpdateThemeUseCase } from './update-theme.use-case';
import { UpdateWorkspacePreferencesUseCase } from './update-workspace-preferences.use-case';
import { UpsertInstalledAppearanceExtensionUseCase } from './upsert-installed-appearance-extension.use-case';

@Injectable()
export class AppearanceService
  implements AppearanceRegistryContract, AppearanceResolverContract, AppearanceIconResolverContract, AppearanceArtifactImporterContract
{
  constructor(
    private readonly listThemesUseCase: ListThemesUseCase,
    private readonly listIconThemesUseCase: ListIconThemesUseCase,
    private readonly listInstalledAppearanceExtensionsUseCase: ListInstalledAppearanceExtensionsUseCase,
    private readonly listMarketplaceAppearanceExtensionsUseCase: ListMarketplaceAppearanceExtensionsUseCase,
    private readonly upsertInstalledAppearanceExtensionUseCase: UpsertInstalledAppearanceExtensionUseCase,
    private readonly listAvailableIconThemesUseCase: ListAvailableIconThemesUseCase,
    private readonly listAvailableColorThemesUseCase: ListAvailableColorThemesUseCase,
    private readonly listAvailableProductIconThemesUseCase: ListAvailableProductIconThemesUseCase,
    private readonly getActiveAppearanceUseCase: GetActiveAppearanceUseCase,
    private readonly createThemeUseCase: CreateThemeUseCase,
    private readonly updateThemeUseCase: UpdateThemeUseCase,
    private readonly deleteThemeUseCase: DeleteThemeUseCase,
    private readonly createIconThemeUseCase: CreateIconThemeUseCase,
    private readonly updateIconThemeUseCase: UpdateIconThemeUseCase,
    private readonly deleteIconThemeUseCase: DeleteIconThemeUseCase,
    private readonly applyThemeUseCase: ApplyThemeUseCase,
    private readonly resetThemeUseCase: ResetThemeUseCase,
    private readonly applyIconThemeUseCase: ApplyIconThemeUseCase,
    private readonly resetIconThemeUseCase: ResetIconThemeUseCase,
    private readonly updateWorkspacePreferencesUseCase: UpdateWorkspacePreferencesUseCase,
    private readonly getAppearanceSettingsUseCase: GetAppearanceSettingsUseCase,
    private readonly updateAppearanceSettingsUseCase: UpdateAppearanceSettingsUseCase,
    private readonly resetAppearanceSettingsUseCase: ResetAppearanceSettingsUseCase,
    private readonly getEffectiveIconThemeForSpaceUseCase: GetEffectiveIconThemeForSpaceUseCase,
    private readonly getEffectiveColorThemeUseCase: GetEffectiveColorThemeUseCase,
    private readonly getEffectiveProductIconThemeUseCase: GetEffectiveProductIconThemeUseCase,
    private readonly resolveIconUseCase: ResolveIconUseCase,
    private readonly resolveIconsUseCase: ResolveIconsUseCase,
    private readonly exportThemeUseCase: ExportThemeUseCase,
    private readonly exportIconThemeUseCase: ExportIconThemeUseCase,
    private readonly importMarketplaceArtifactUseCase: ImportMarketplaceArtifactUseCase,
    private readonly importLocalAppearanceExtensionUseCase: ImportLocalAppearanceExtensionUseCase,
    private readonly installMarketplaceAppearanceExtensionUseCase: InstallMarketplaceAppearanceExtensionUseCase,
  ) {}

  async listThemes(): Promise<AppearanceThemeEntity[]> {
    return this.listThemesUseCase.execute();
  }

  async listIconThemes(): Promise<AppearanceIconThemeEntity[]> {
    return this.listIconThemesUseCase.execute();
  }

  async listInstalledAppearanceExtensions(): Promise<InstalledAppearanceExtension[]> {
    return this.listInstalledAppearanceExtensionsUseCase.execute();
  }

  async listMarketplaceAppearanceExtensions(
    input: ListMarketplaceAppearanceExtensionsInputType = { filter: 'all', limit: 24 },
  ): Promise<MarketplaceAppearanceExtension[]> {
    return this.listMarketplaceAppearanceExtensionsUseCase.execute(input);
  }

  async upsertInstalledAppearanceExtension(extension: InstalledAppearanceExtension): Promise<InstalledAppearanceExtension> {
    return this.upsertInstalledAppearanceExtensionUseCase.execute(extension);
  }

  async listAvailableIconThemes(): Promise<IconThemeManifest[]> {
    return this.listAvailableIconThemesUseCase.execute();
  }

  async listAvailableColorThemes(): Promise<ColorThemeManifest[]> {
    return this.listAvailableColorThemesUseCase.execute();
  }

  async listAvailableProductIconThemes(): Promise<ProductIconThemeManifest[]> {
    return this.listAvailableProductIconThemesUseCase.execute();
  }

  async getActiveAppearance(): Promise<AppearanceActiveResult> {
    return this.getActiveAppearanceUseCase.execute();
  }

  async createTheme(data: AppearanceThemeInput & { sourceListingId?: string | null; apply?: boolean }): Promise<AppearanceThemeEntity> {
    return this.createThemeUseCase.execute(data);
  }

  async updateTheme(data: Partial<AppearanceThemeInput> & { id: string; sourceListingId?: string | null; apply?: boolean }): Promise<AppearanceThemeEntity> {
    return this.updateThemeUseCase.execute(data);
  }

  async deleteTheme(id: string): Promise<{ success: boolean }> {
    return this.deleteThemeUseCase.execute(id);
  }

  async createIconTheme(data: AppearanceIconThemeInput & { sourceListingId?: string | null; apply?: boolean }): Promise<AppearanceIconThemeEntity> {
    return this.createIconThemeUseCase.execute(data);
  }

  async updateIconTheme(
    data: Partial<AppearanceIconThemeInput> & { id: string; sourceListingId?: string | null; apply?: boolean },
  ): Promise<AppearanceIconThemeEntity> {
    return this.updateIconThemeUseCase.execute(data);
  }

  async deleteIconTheme(id: string): Promise<{ success: boolean }> {
    return this.deleteIconThemeUseCase.execute(id);
  }

  async applyTheme(id: string): Promise<AppearancePreferenceEntity> {
    return this.applyThemeUseCase.execute(id);
  }

  async resetTheme(): Promise<AppearancePreferenceEntity> {
    return this.resetThemeUseCase.execute();
  }

  async applyIconTheme(id: string): Promise<AppearancePreferenceEntity> {
    return this.applyIconThemeUseCase.execute(id);
  }

  async resetIconTheme(): Promise<AppearancePreferenceEntity> {
    return this.resetIconThemeUseCase.execute();
  }

  async updateWorkspacePreferences(data: Partial<AppearanceWorkspacePreferencesInput>): Promise<AppearancePreferenceEntity> {
    return this.updateWorkspacePreferencesUseCase.execute(data);
  }

  async getAppearanceSettings(): Promise<AppearanceSettings> {
    return this.getAppearanceSettingsUseCase.execute();
  }

  async updateAppearanceSettings(settings: UpdateAppearanceSettingsInputType): Promise<AppearanceSettings> {
    return this.updateAppearanceSettingsUseCase.execute(settings);
  }

  async resetAppearanceSettings(): Promise<AppearanceSettings> {
    return this.resetAppearanceSettingsUseCase.execute();
  }

  async getEffectiveIconThemeForSpace(space: AppearanceSpace): Promise<IconThemeManifest> {
    return this.getEffectiveIconThemeForSpaceUseCase.execute(space);
  }

  async getEffectiveColorTheme(): Promise<ResolvedColorTheme> {
    return this.getEffectiveColorThemeUseCase.execute();
  }

  async getEffectiveProductIconTheme(): Promise<ProductIconThemeManifest | null> {
    return this.getEffectiveProductIconThemeUseCase.execute();
  }

  async resolveIcon(input: ResolveIconInput): Promise<ResolvedIcon> {
    return this.resolveIconUseCase.execute(input);
  }

  async resolveIcons(input: ResolveIconsInput): Promise<ResolvedIcon[]> {
    return this.resolveIconsUseCase.execute(input);
  }

  async exportTheme(id: string): Promise<AppearanceThemeInput> {
    return this.exportThemeUseCase.execute(id);
  }

  async exportIconTheme(id: string): Promise<AppearanceIconThemeInput> {
    return this.exportIconThemeUseCase.execute(id);
  }

  async importMarketplaceArtifact(artifact: MarketplaceArtifactInput, sourceListingId?: string | null): Promise<ImportMarketplaceArtifactResult> {
    return this.importMarketplaceArtifactUseCase.execute(artifact, sourceListingId);
  }

  async importLocalAppearanceExtension(input: ImportLocalAppearanceExtensionInputType): Promise<ImportLocalAppearanceExtensionResult> {
    return this.importLocalAppearanceExtensionUseCase.execute(input);
  }

  async installMarketplaceAppearanceExtension(input: InstallMarketplaceAppearanceExtensionInputType): Promise<ImportLocalAppearanceExtensionResult> {
    return this.installMarketplaceAppearanceExtensionUseCase.execute(input);
  }
}
