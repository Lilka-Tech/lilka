import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import {
  type AppearanceSettings,
  type AppearanceSpace,
  BUILTIN_COLOR_THEME_ID,
  BUILTIN_ICON_THEME_ID,
  type ColorThemeManifest,
  type IconThemeManifest,
  type InstalledAppearanceExtension,
  type MarketplaceAppearanceExtension,
  type ProductIconThemeManifest,
  type ResolvedColorTheme,
  type ResolvedIcon,
  type ResolveIconInput,
} from '@/server/shared/schemas/appearance-schemas';
import { AppearanceArtifactImporterContract } from '../contracts/appearance-artifact-importer.contract';
import { AppearanceExtensionPackageInstallerContract } from '../contracts/appearance-extension-package-installer.contract';
import { AppearanceIconResolverContract } from '../contracts/appearance-icon-resolver.contract';
import { AppearanceMarketplaceCatalogContract } from '../contracts/appearance-marketplace-catalog.contract';
import { AppearanceRegistryContract } from '../contracts/appearance-registry.contract';
import { AppearanceResolverContract } from '../contracts/appearance-resolver.contract';
import type {
  AppearanceIconThemeInput,
  AppearanceThemeInput,
  AppearanceWorkspacePreferencesInput,
  ImportLocalAppearanceExtensionInputType,
  InstallMarketplaceAppearanceExtensionInputType,
  ListMarketplaceAppearanceExtensionsInputType,
  MarketplaceArtifactInput,
  UpdateAppearanceSettingsInputType,
} from '../dtos/appearance.dto';
import type { AppearanceExtensionEntity } from '../entities/appearance-extension.entity';
import type { AppearanceIconThemeEntity } from '../entities/appearance-icon-theme.entity';
import type { AppearancePreferenceEntity } from '../entities/appearance-preference.entity';
import type { AppearanceThemeEntity } from '../entities/appearance-theme.entity';
import { AppearanceRepository } from '../repositories/appearance.repository';
import { AppearanceBuiltInRegistryService } from '../services/appearance-built-in-registry.service';
import { AppearanceColorThemeResolverService } from '../services/appearance-color-theme-resolver.service';
import { AppearanceIconThemeResolverService } from '../services/appearance-icon-theme-resolver.service';

@Injectable()
export class AppearanceService
  implements AppearanceRegistryContract, AppearanceResolverContract, AppearanceIconResolverContract, AppearanceArtifactImporterContract
{
  constructor(
    private readonly repository: AppearanceRepository,
    private readonly builtInRegistry: AppearanceBuiltInRegistryService,
    private readonly colorThemeResolver: AppearanceColorThemeResolverService,
    private readonly iconThemeResolver: AppearanceIconThemeResolverService,
    private readonly packageInstaller: AppearanceExtensionPackageInstallerContract,
    private readonly marketplaceCatalog: AppearanceMarketplaceCatalogContract,
    private readonly logger: PinoLogger,
  ) {}

  async listThemes() {
    return this.repository.listThemes();
  }

  async listIconThemes() {
    return this.repository.listIconThemes();
  }

  async listInstalledAppearanceExtensions(): Promise<InstalledAppearanceExtension[]> {
    this.logger.info('listInstalledAppearanceExtensions input={}');
    const installed = await this.repository.listInstalledExtensions();
    const result = [...this.builtInRegistry.listInstalledExtensions(), ...installed.map((extension) => this.extensionToManifest(extension))];
    this.logger.info(`listInstalledAppearanceExtensions completed count=${result.length}`);
    return result;
  }

  async listMarketplaceAppearanceExtensions(
    input: ListMarketplaceAppearanceExtensionsInputType = { filter: 'all' },
  ): Promise<MarketplaceAppearanceExtension[]> {
    this.logger.info(`listMarketplaceAppearanceExtensions input=${input.filter}`);
    const installedIds = new Set((await this.listInstalledAppearanceExtensions()).map((extension) => extension.id));
    const catalogExtensions = await this.marketplaceCatalog.listAppearanceExtensions();
    const result = catalogExtensions
      .map((extension) => this.withInstallState(extension, installedIds))
      .filter((extension) => this.matchesMarketplaceFilter(extension, input.filter));
    this.logger.info(`listMarketplaceAppearanceExtensions completed count=${result.length}`);
    return result;
  }

  async upsertInstalledAppearanceExtension(extension: InstalledAppearanceExtension): Promise<InstalledAppearanceExtension> {
    this.logger.info(`upsertInstalledAppearanceExtension input=${extension.id}`);
    const saved = await this.repository.saveExtension(
      this.repository.createExtension({
        id: extension.id,
        publisher: extension.publisher ?? null,
        name: extension.name,
        version: extension.version ?? null,
        displayName: extension.displayName ?? null,
        source: extension.source,
        iconThemes: extension.iconThemes,
        colorThemes: extension.colorThemes,
        productIconThemes: extension.productIconThemes ?? [],
        installedPath: extension.installedPath ?? null,
        enabled: extension.enabled,
      }),
    );
    const result = this.extensionToManifest(saved);
    this.logger.info(`upsertInstalledAppearanceExtension completed id=${result.id}`);
    return result;
  }

  async listAvailableIconThemes(): Promise<IconThemeManifest[]> {
    this.logger.info('listAvailableIconThemes input={}');
    const installedExtensions = await this.repository.listInstalledExtensions();
    const installedExtensionThemes = installedExtensions.flatMap((extension) => extension.iconThemes);
    const storedIconThemes = (await this.repository.listIconThemes()).map((theme) => this.iconThemeEntityToManifest(theme));
    const result = this.dedupeById([...this.builtInRegistry.listIconThemes(), ...installedExtensionThemes, ...storedIconThemes]);
    this.logger.info(`listAvailableIconThemes completed count=${result.length}`);
    return result;
  }

  async listAvailableColorThemes(): Promise<ColorThemeManifest[]> {
    this.logger.info('listAvailableColorThemes input={}');
    const installedExtensions = await this.repository.listInstalledExtensions();
    const installedExtensionThemes = installedExtensions.flatMap((extension) => extension.colorThemes);
    const storedThemes = (await this.repository.listThemes()).map((theme) => this.themeEntityToManifest(theme));
    const result = this.dedupeById([...this.builtInRegistry.listColorThemes(), ...installedExtensionThemes, ...storedThemes]);
    this.logger.info(`listAvailableColorThemes completed count=${result.length}`);
    return result;
  }

  async listAvailableProductIconThemes(): Promise<ProductIconThemeManifest[]> {
    this.logger.info('listAvailableProductIconThemes input={}');
    const installedExtensions = await this.repository.listInstalledExtensions();
    const installedExtensionThemes = installedExtensions.flatMap((extension) => extension.productIconThemes ?? []);
    const result = this.dedupeById(installedExtensionThemes);
    this.logger.info(`listAvailableProductIconThemes completed count=${result.length}`);
    return result;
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
      preferences.colorThemeId = BUILTIN_COLOR_THEME_ID;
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
        definition: data.definition ?? null,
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
      definition: data.definition ?? iconTheme.definition,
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
      preferences.defaultIconThemeId = BUILTIN_ICON_THEME_ID;
      preferences.codeIconThemeId = preferences.codeIconThemeId === id ? null : preferences.codeIconThemeId;
      preferences.coworkIconThemeId = preferences.coworkIconThemeId === id ? null : preferences.coworkIconThemeId;
      await this.repository.savePreferences(preferences);
    }
    return { success: await this.repository.deleteIconTheme(id) };
  }

  async applyTheme(id: string) {
    const theme = await this.repository.findThemeById(id);
    const availableTheme = theme ?? (await this.findColorThemeManifest(id));
    if (!availableTheme) throw new NotFoundException('Theme not found');
    const preferences = await this.repository.getOrCreatePreferences();
    preferences.activeThemeId = theme ? id : null;
    preferences.colorThemeId = id;
    return this.repository.savePreferences(preferences);
  }

  async resetTheme() {
    const preferences = await this.repository.getOrCreatePreferences();
    preferences.activeThemeId = null;
    preferences.colorThemeId = BUILTIN_COLOR_THEME_ID;
    return this.repository.savePreferences(preferences);
  }

  async applyIconTheme(id: string) {
    const iconTheme = await this.repository.findIconThemeById(id);
    const availableTheme = iconTheme ?? (await this.findIconThemeManifest(id));
    if (!availableTheme) throw new NotFoundException('Icon theme not found');
    const preferences = await this.repository.getOrCreatePreferences();
    preferences.activeIconThemeId = iconTheme ? id : null;
    preferences.defaultIconThemeId = id;
    return this.repository.savePreferences(preferences);
  }

  async resetIconTheme() {
    const preferences = await this.repository.getOrCreatePreferences();
    preferences.activeIconThemeId = null;
    preferences.defaultIconThemeId = BUILTIN_ICON_THEME_ID;
    preferences.codeIconThemeId = null;
    preferences.coworkIconThemeId = null;
    return this.repository.savePreferences(preferences);
  }

  async updateWorkspacePreferences(data: Partial<AppearanceWorkspacePreferencesInput>) {
    const preferences = await this.repository.getOrCreatePreferences();
    Object.assign(preferences, data);
    return this.repository.savePreferences(preferences);
  }

  async getAppearanceSettings(): Promise<AppearanceSettings> {
    this.logger.info('getAppearanceSettings input={}');
    const preferences = await this.repository.getOrCreatePreferences();
    const result = this.preferencesToSettings(preferences);
    this.logger.info('getAppearanceSettings completed');
    return result;
  }

  async updateAppearanceSettings(settings: UpdateAppearanceSettingsInputType): Promise<AppearanceSettings> {
    this.logger.info('updateAppearanceSettings input={}');
    const preferences = await this.repository.getOrCreatePreferences();
    if (settings.colorThemeId !== undefined) {
      preferences.colorThemeId = settings.colorThemeId;
      preferences.activeThemeId = (await this.repository.findThemeById(settings.colorThemeId)) ? settings.colorThemeId : null;
    }
    if (settings.iconThemeBySpace !== undefined) {
      const iconThemeBySpace = settings.iconThemeBySpace;
      if (iconThemeBySpace.default !== undefined) {
        preferences.defaultIconThemeId = iconThemeBySpace.default;
        preferences.activeIconThemeId = (await this.repository.findIconThemeById(iconThemeBySpace.default)) ? iconThemeBySpace.default : null;
      }
      if ('code' in iconThemeBySpace) preferences.codeIconThemeId = iconThemeBySpace.code ?? null;
      if ('cowork' in iconThemeBySpace) preferences.coworkIconThemeId = iconThemeBySpace.cowork ?? null;
    }
    if ('productIconThemeId' in settings) preferences.productIconThemeId = settings.productIconThemeId ?? null;
    const saved = await this.repository.savePreferences(preferences);
    this.logger.info('updateAppearanceSettings completed');
    return this.preferencesToSettings(saved);
  }

  async resetAppearanceSettings(): Promise<AppearanceSettings> {
    this.logger.info('resetAppearanceSettings input={}');
    const preferences = await this.repository.getOrCreatePreferences();
    preferences.activeThemeId = null;
    preferences.activeIconThemeId = null;
    preferences.colorThemeId = BUILTIN_COLOR_THEME_ID;
    preferences.defaultIconThemeId = BUILTIN_ICON_THEME_ID;
    preferences.codeIconThemeId = null;
    preferences.coworkIconThemeId = null;
    preferences.productIconThemeId = null;
    const saved = await this.repository.savePreferences(preferences);
    this.logger.info('resetAppearanceSettings completed');
    return this.preferencesToSettings(saved);
  }

  async getEffectiveIconThemeForSpace(space: AppearanceSpace): Promise<IconThemeManifest> {
    this.logger.info(`getEffectiveIconThemeForSpace input=${space}`);
    const settings = await this.getAppearanceSettings();
    const selectedThemeId = space === 'default' ? settings.iconThemeBySpace.default : (settings.iconThemeBySpace[space] ?? settings.iconThemeBySpace.default);
    const result = (await this.findIconThemeManifest(selectedThemeId)) ?? this.builtInRegistry.listIconThemes()[0];
    this.logger.info(`getEffectiveIconThemeForSpace completed id=${result.id}`);
    return result;
  }

  async getEffectiveColorTheme(): Promise<ResolvedColorTheme> {
    this.logger.info('getEffectiveColorTheme input={}');
    const settings = await this.getAppearanceSettings();
    const manifest = (await this.findColorThemeManifest(settings.colorThemeId)) ?? this.builtInRegistry.listColorThemes()[0];
    const result = this.colorThemeResolver.resolve(manifest);
    this.logger.info(`getEffectiveColorTheme completed id=${result.id}`);
    return result;
  }

  async getEffectiveProductIconTheme(): Promise<ProductIconThemeManifest | null> {
    this.logger.info('getEffectiveProductIconTheme input={}');
    const settings = await this.getAppearanceSettings();
    if (!settings.productIconThemeId) {
      this.logger.info('getEffectiveProductIconTheme completed id=null');
      return null;
    }
    const themes = await this.listAvailableProductIconThemes();
    const result = themes.find((theme) => theme.id === settings.productIconThemeId) ?? null;
    this.logger.info(`getEffectiveProductIconTheme completed id=${result?.id ?? 'null'}`);
    return result;
  }

  async resolveIcon(input: ResolveIconInput): Promise<ResolvedIcon> {
    this.logger.info(`resolveIcon input=${input.space}:${input.kind}:${input.name}`);
    const theme = await this.getEffectiveIconThemeForSpace(input.space);
    const result = this.iconThemeResolver.resolve(input, theme);
    this.logger.info(`resolveIcon completed type=${result.type}`);
    return result;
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
      definition: iconTheme.definition ?? undefined,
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

  async importLocalAppearanceExtension(input: ImportLocalAppearanceExtensionInputType) {
    this.logger.info(`importLocalAppearanceExtension input=${input.sourcePath}`);
    const result = await this.packageInstaller.installLocalPackage(input);
    const extension = await this.upsertInstalledAppearanceExtension(result.extension);
    this.logger.info(`importLocalAppearanceExtension completed id=${extension.id}`);
    return {
      extension,
      warnings: result.warnings,
    };
  }

  async installMarketplaceAppearanceExtension(input: InstallMarketplaceAppearanceExtensionInputType) {
    this.logger.info(`installMarketplaceAppearanceExtension input=${input.id}`);
    const candidate = await this.marketplaceCatalog.findInstallCandidate(input.id);
    if (!candidate) throw new NotFoundException('Marketplace appearance extension not found');

    const existingExtension = (await this.listInstalledAppearanceExtensions()).find((extension) => extension.id === input.id);
    if (existingExtension) {
      this.logger.info(`installMarketplaceAppearanceExtension completed alreadyInstalled=true id=${input.id}`);
      return {
        extension: existingExtension,
        warnings: ['Appearance extension is already installed.'],
      };
    }

    if (!candidate.extension.compatible) {
      throw new BadRequestException(candidate.extension.installUnavailableReason ?? 'Marketplace appearance extension is not compatible');
    }
    if (!candidate.extension.installable || !candidate.installedExtension) {
      throw new BadRequestException(candidate.extension.installUnavailableReason ?? 'Marketplace appearance extension install is not available yet');
    }
    const extension = await this.upsertInstalledAppearanceExtension(candidate.installedExtension);
    this.logger.info(`installMarketplaceAppearanceExtension completed id=${extension.id}`);
    return {
      extension,
      warnings: candidate.warnings ?? [],
    };
  }

  private preferencesToSettings(preferences: AppearancePreferenceEntity): AppearanceSettings {
    const defaultIconThemeId = preferences.defaultIconThemeId ?? preferences.activeIconThemeId ?? BUILTIN_ICON_THEME_ID;
    return {
      colorThemeId: preferences.colorThemeId ?? preferences.activeThemeId ?? BUILTIN_COLOR_THEME_ID,
      iconThemeBySpace: {
        default: defaultIconThemeId,
        code: preferences.codeIconThemeId ?? undefined,
        cowork: preferences.coworkIconThemeId ?? undefined,
      },
      productIconThemeId: preferences.productIconThemeId ?? undefined,
    };
  }

  private extensionToManifest(extension: AppearanceExtensionEntity): InstalledAppearanceExtension {
    return {
      id: extension.id,
      publisher: extension.publisher ?? undefined,
      name: extension.name,
      version: extension.version ?? undefined,
      displayName: extension.displayName ?? undefined,
      source: extension.source,
      iconThemes: extension.iconThemes,
      colorThemes: extension.colorThemes,
      productIconThemes: extension.productIconThemes ?? undefined,
      installedPath: extension.installedPath ?? undefined,
      enabled: extension.enabled,
    };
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

  private matchesMarketplaceFilter(extension: MarketplaceAppearanceExtension, filter: ListMarketplaceAppearanceExtensionsInputType['filter']): boolean {
    if (filter === 'all') return true;
    if (filter === 'installed') return extension.installed;
    if (filter === 'compatible') return extension.compatible;
    return extension.categories.includes(filter);
  }

  private iconThemeEntityToManifest(theme: AppearanceIconThemeEntity): IconThemeManifest {
    return {
      id: theme.id,
      label: theme.name,
      sourceExtensionId: theme.sourceListingId ? `lilka-marketplace:${theme.sourceListingId}` : `lilka-local:${theme.id}`,
      definition: theme.definition ?? undefined,
      capabilities: {
        fileIcons: true,
        folderIcons: true,
        svg: false,
        font: false,
      },
    };
  }

  private themeEntityToManifest(theme: AppearanceThemeEntity): ColorThemeManifest {
    return {
      id: theme.id,
      label: theme.name,
      sourceExtensionId: theme.sourceListingId ? `lilka-marketplace:${theme.sourceListingId}` : `lilka-local:${theme.id}`,
      uiTheme: theme.modeHint === 'dark' ? 'vs-dark' : 'vs-light',
      tokens: theme.tokens,
      preview: theme.preview ?? undefined,
    };
  }

  private async findIconThemeManifest(id: string): Promise<IconThemeManifest | null> {
    const themes = await this.listAvailableIconThemes();
    return themes.find((theme) => theme.id === id) ?? null;
  }

  private async findColorThemeManifest(id: string): Promise<ColorThemeManifest | null> {
    const themes = await this.listAvailableColorThemes();
    return themes.find((theme) => theme.id === id) ?? null;
  }

  private dedupeById<T extends { id: string }>(items: T[]): T[] {
    const seen = new Set<string>();
    return items.filter((item) => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    });
  }
}
