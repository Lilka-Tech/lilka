import type { AppearanceMarketplaceCatalogContract } from '@/server/lilka/appearance/domain/contracts/appearance-marketplace-catalog.contract';
import { AppearanceBuiltInRegistryService } from '@/server/lilka/appearance/domain/services/appearance-built-in-registry.service';
import { AppearanceColorThemeResolverService } from '@/server/lilka/appearance/domain/services/appearance-color-theme-resolver.service';
import { AppearanceIconThemeResolverService } from '@/server/lilka/appearance/domain/services/appearance-icon-theme-resolver.service';
import { AppearanceIconThemeSafetyService } from '@/server/lilka/appearance/domain/services/appearance-icon-theme-safety.service';
import { ApplyIconThemeUseCase } from '@/server/lilka/appearance/domain/use-cases/apply-icon-theme.use-case';
import { ApplyThemeUseCase } from '@/server/lilka/appearance/domain/use-cases/apply-theme.use-case';
import { CreateIconThemeUseCase } from '@/server/lilka/appearance/domain/use-cases/create-icon-theme.use-case';
import { CreateThemeUseCase } from '@/server/lilka/appearance/domain/use-cases/create-theme.use-case';
import { DeleteIconThemeUseCase } from '@/server/lilka/appearance/domain/use-cases/delete-icon-theme.use-case';
import { DeleteThemeUseCase } from '@/server/lilka/appearance/domain/use-cases/delete-theme.use-case';
import { ExportIconThemeUseCase } from '@/server/lilka/appearance/domain/use-cases/export-icon-theme.use-case';
import { ExportThemeUseCase } from '@/server/lilka/appearance/domain/use-cases/export-theme.use-case';
import { GetActiveAppearanceUseCase } from '@/server/lilka/appearance/domain/use-cases/get-active-appearance.use-case';
import { GetAppearanceSettingsUseCase } from '@/server/lilka/appearance/domain/use-cases/get-appearance-settings.use-case';
import { GetEffectiveColorThemeUseCase } from '@/server/lilka/appearance/domain/use-cases/get-effective-color-theme.use-case';
import { GetEffectiveIconThemeForSpaceUseCase } from '@/server/lilka/appearance/domain/use-cases/get-effective-icon-theme-for-space.use-case';
import { GetEffectiveProductIconThemeUseCase } from '@/server/lilka/appearance/domain/use-cases/get-effective-product-icon-theme.use-case';
import { ImportLocalAppearanceExtensionUseCase } from '@/server/lilka/appearance/domain/use-cases/import-local-appearance-extension.use-case';
import { ImportMarketplaceArtifactUseCase } from '@/server/lilka/appearance/domain/use-cases/import-marketplace-artifact.use-case';
import { InstallMarketplaceAppearanceExtensionUseCase } from '@/server/lilka/appearance/domain/use-cases/install-marketplace-appearance-extension.use-case';
import { ListAvailableColorThemesUseCase } from '@/server/lilka/appearance/domain/use-cases/list-available-color-themes.use-case';
import { ListAvailableIconThemesUseCase } from '@/server/lilka/appearance/domain/use-cases/list-available-icon-themes.use-case';
import { ListAvailableProductIconThemesUseCase } from '@/server/lilka/appearance/domain/use-cases/list-available-product-icon-themes.use-case';
import { ListIconThemesUseCase } from '@/server/lilka/appearance/domain/use-cases/list-icon-themes.use-case';
import { ListInstalledAppearanceExtensionsUseCase } from '@/server/lilka/appearance/domain/use-cases/list-installed-appearance-extensions.use-case';
import { ListMarketplaceAppearanceExtensionsUseCase } from '@/server/lilka/appearance/domain/use-cases/list-marketplace-appearance-extensions.use-case';
import { ListThemesUseCase } from '@/server/lilka/appearance/domain/use-cases/list-themes.use-case';
import { ResetAppearanceSettingsUseCase } from '@/server/lilka/appearance/domain/use-cases/reset-appearance-settings.use-case';
import { ResetIconThemeUseCase } from '@/server/lilka/appearance/domain/use-cases/reset-icon-theme.use-case';
import { ResetThemeUseCase } from '@/server/lilka/appearance/domain/use-cases/reset-theme.use-case';
import { ResolveIconUseCase } from '@/server/lilka/appearance/domain/use-cases/resolve-icon.use-case';
import { ResolveIconsUseCase } from '@/server/lilka/appearance/domain/use-cases/resolve-icons.use-case';
import { UpdateAppearanceSettingsUseCase } from '@/server/lilka/appearance/domain/use-cases/update-appearance-settings.use-case';
import { UpdateIconThemeUseCase } from '@/server/lilka/appearance/domain/use-cases/update-icon-theme.use-case';
import { UpdateThemeUseCase } from '@/server/lilka/appearance/domain/use-cases/update-theme.use-case';
import { UpdateWorkspacePreferencesUseCase } from '@/server/lilka/appearance/domain/use-cases/update-workspace-preferences.use-case';
import { UpsertInstalledAppearanceExtensionUseCase } from '@/server/lilka/appearance/domain/use-cases/upsert-installed-appearance-extension.use-case';
import { AppearanceInstalledAssetHydratorAdapter } from '@/server/lilka/appearance/outbound/adapters/appearance-installed-asset-hydrator.adapter';
import { BUILTIN_COLOR_THEME_ID, BUILTIN_ICON_THEME_ID } from '@/server/shared/schemas/appearance-schemas';

type LegacyAppearanceRepositoryOverrides = {
  getOrCreatePreferences: () => Promise<any>;
  savePreferences: (preferences: any) => Promise<any>;
  listInstalledExtensions: () => Promise<any[]>;
  listIconThemes: () => Promise<any[]>;
  listThemes: () => Promise<any[]>;
  findThemeById: (id: string) => Promise<any | null>;
  findIconThemeById: (id: string) => Promise<any | null>;
  createTheme: (theme: any) => any;
  createIconTheme: (theme: any) => any;
  saveTheme: (theme: any) => Promise<any>;
  saveIconTheme: (theme: any) => Promise<any>;
  createExtension: (extension: any) => any;
  saveExtension: (extension: any) => Promise<any>;
  deleteTheme: (id: string) => Promise<boolean>;
  deleteIconTheme: (id: string) => Promise<boolean>;
};

export function createAppearanceService(
  overrides: Partial<LegacyAppearanceRepositoryOverrides> = {},
  marketplaceCatalog: Partial<AppearanceMarketplaceCatalogContract> = {},
) {
  const installedExtensions: unknown[] = [];
  const themes: unknown[] = [];
  const iconThemes: unknown[] = [];
  const preferences = {
    id: 'settings',
    activeThemeId: null,
    activeIconThemeId: null,
    colorThemeId: BUILTIN_COLOR_THEME_ID,
    defaultIconThemeId: BUILTIN_ICON_THEME_ID,
    codeIconThemeId: null,
    coworkIconThemeId: null,
    productIconThemeId: null,
    workspaceNavPlacement: 'left' as const,
    codeActivityPlacement: 'left' as const,
    codeChatPlacement: 'right' as const,
  };

  const legacyRepository: LegacyAppearanceRepositoryOverrides = {
    getOrCreatePreferences: async () => preferences,
    savePreferences: async (next: typeof preferences) => Object.assign(preferences, next),
    listInstalledExtensions: async () => installedExtensions,
    listIconThemes: async () => iconThemes,
    listThemes: async () => themes,
    findThemeById: async (id: string) => themes.find((theme) => (theme as { id: string }).id === id) ?? null,
    findIconThemeById: async (id: string) => iconThemes.find((theme) => (theme as { id: string }).id === id) ?? null,
    createTheme: (theme: unknown) => ({ id: `theme-${crypto.randomUUID()}`, ...(theme as Record<string, unknown>) }),
    createIconTheme: (theme: unknown) => ({ id: `icon-theme-${crypto.randomUUID()}`, ...(theme as Record<string, unknown>) }),
    saveTheme: async (theme: unknown) => {
      const nextTheme = theme as { id: string };
      const existingIndex = themes.findIndex((item) => (item as { id: string }).id === nextTheme.id);
      if (existingIndex >= 0) themes[existingIndex] = theme;
      else themes.push(theme);
      return theme;
    },
    saveIconTheme: async (theme: unknown) => {
      const nextTheme = theme as { id: string };
      const existingIndex = iconThemes.findIndex((item) => (item as { id: string }).id === nextTheme.id);
      if (existingIndex >= 0) iconThemes[existingIndex] = theme;
      else iconThemes.push(theme);
      return theme;
    },
    createExtension: (extension: unknown) => extension,
    saveExtension: async (extension: unknown) => {
      const nextExtension = extension as { id: string };
      const existingIndex = installedExtensions.findIndex((item) => (item as { id: string }).id === nextExtension.id);
      if (existingIndex >= 0) installedExtensions[existingIndex] = extension;
      else installedExtensions.push(extension);
      return extension;
    },
    deleteTheme: async (id: string) => {
      const index = themes.findIndex((theme) => (theme as { id: string }).id === id);
      if (index < 0) return false;
      themes.splice(index, 1);
      return true;
    },
    deleteIconTheme: async (id: string) => {
      const index = iconThemes.findIndex((theme) => (theme as { id: string }).id === id);
      if (index < 0) return false;
      iconThemes.splice(index, 1);
      return true;
    },
    ...overrides,
  };

  const logger = { info: () => undefined, error: () => undefined, warn: () => undefined, debug: () => undefined } as any;
  const themeRepository = {
    list: legacyRepository.listThemes,
    findById: legacyRepository.findThemeById,
    create: legacyRepository.createTheme,
    save: legacyRepository.saveTheme,
    delete: legacyRepository.deleteTheme,
  } as any;
  const iconThemeRepository = {
    list: legacyRepository.listIconThemes,
    findById: legacyRepository.findIconThemeById,
    create: legacyRepository.createIconTheme,
    save: legacyRepository.saveIconTheme,
    delete: legacyRepository.deleteIconTheme,
  } as any;
  const extensionRepository = {
    listEnabled: legacyRepository.listInstalledExtensions,
    create: legacyRepository.createExtension,
    save: legacyRepository.saveExtension,
  } as any;
  const preferenceRepository = {
    getOrCreate: legacyRepository.getOrCreatePreferences,
    save: legacyRepository.savePreferences,
  } as any;

  const builtInRegistry = new AppearanceBuiltInRegistryService();
  const colorThemeResolver = new AppearanceColorThemeResolverService();
  const iconThemeResolver = new AppearanceIconThemeResolverService();
  const iconThemeSafety = new AppearanceIconThemeSafetyService();
  const packageInstaller = { installLocalPackage: async () => ({ extension: {} as any, warnings: [] }) };
  const catalog = {
    listAppearanceExtensions: async () => [],
    findInstallCandidate: async () => null,
    ...marketplaceCatalog,
  } as AppearanceMarketplaceCatalogContract;
  const installedAssetHydrator = new AppearanceInstalledAssetHydratorAdapter(logger);

  const listThemesUseCase = new ListThemesUseCase(themeRepository, logger);
  const listIconThemesUseCase = new ListIconThemesUseCase(iconThemeRepository, logger);
  const listInstalledAppearanceExtensionsUseCase = new ListInstalledAppearanceExtensionsUseCase(extensionRepository, builtInRegistry, logger);
  const listMarketplaceAppearanceExtensionsUseCase = new ListMarketplaceAppearanceExtensionsUseCase(catalog, listInstalledAppearanceExtensionsUseCase, logger);
  const upsertInstalledAppearanceExtensionUseCase = new UpsertInstalledAppearanceExtensionUseCase(extensionRepository, logger);
  const listAvailableIconThemesUseCase = new ListAvailableIconThemesUseCase(iconThemeRepository, extensionRepository, builtInRegistry, logger);
  const listAvailableColorThemesUseCase = new ListAvailableColorThemesUseCase(themeRepository, extensionRepository, builtInRegistry, logger);
  const listAvailableProductIconThemesUseCase = new ListAvailableProductIconThemesUseCase(extensionRepository, logger);
  const getActiveAppearanceUseCase = new GetActiveAppearanceUseCase(preferenceRepository, themeRepository, iconThemeRepository, logger);
  const applyThemeUseCase = new ApplyThemeUseCase(themeRepository, preferenceRepository, listAvailableColorThemesUseCase, logger);
  const resetThemeUseCase = new ResetThemeUseCase(preferenceRepository, logger);
  const applyIconThemeUseCase = new ApplyIconThemeUseCase(iconThemeRepository, preferenceRepository, listAvailableIconThemesUseCase, logger);
  const resetIconThemeUseCase = new ResetIconThemeUseCase(preferenceRepository, logger);
  const createThemeUseCase = new CreateThemeUseCase(themeRepository, applyThemeUseCase, logger);
  const updateThemeUseCase = new UpdateThemeUseCase(themeRepository, applyThemeUseCase, logger);
  const deleteThemeUseCase = new DeleteThemeUseCase(themeRepository, preferenceRepository, logger);
  const createIconThemeUseCase = new CreateIconThemeUseCase(iconThemeRepository, iconThemeSafety, applyIconThemeUseCase, logger);
  const updateIconThemeUseCase = new UpdateIconThemeUseCase(iconThemeRepository, iconThemeSafety, applyIconThemeUseCase, logger);
  const deleteIconThemeUseCase = new DeleteIconThemeUseCase(iconThemeRepository, preferenceRepository, logger);
  const updateWorkspacePreferencesUseCase = new UpdateWorkspacePreferencesUseCase(preferenceRepository, logger);
  const getAppearanceSettingsUseCase = new GetAppearanceSettingsUseCase(preferenceRepository, logger);
  const updateAppearanceSettingsUseCase = new UpdateAppearanceSettingsUseCase(preferenceRepository, themeRepository, iconThemeRepository, logger);
  const resetAppearanceSettingsUseCase = new ResetAppearanceSettingsUseCase(preferenceRepository, logger);
  const getEffectiveIconThemeForSpaceUseCase = new GetEffectiveIconThemeForSpaceUseCase(
    getAppearanceSettingsUseCase,
    listAvailableIconThemesUseCase,
    builtInRegistry,
    logger,
  );
  const getEffectiveColorThemeUseCase = new GetEffectiveColorThemeUseCase(
    getAppearanceSettingsUseCase,
    listAvailableColorThemesUseCase,
    builtInRegistry,
    colorThemeResolver,
    logger,
  );
  const getEffectiveProductIconThemeUseCase = new GetEffectiveProductIconThemeUseCase(
    getAppearanceSettingsUseCase,
    listAvailableProductIconThemesUseCase,
    logger,
  );
  const resolveIconUseCase = new ResolveIconUseCase(
    getEffectiveIconThemeForSpaceUseCase,
    iconThemeResolver,
    installedAssetHydrator,
    extensionRepository,
    logger,
  );
  const resolveIconsUseCase = new ResolveIconsUseCase(
    getEffectiveIconThemeForSpaceUseCase,
    iconThemeResolver,
    installedAssetHydrator,
    extensionRepository,
    logger,
  );
  const exportThemeUseCase = new ExportThemeUseCase(themeRepository, logger);
  const exportIconThemeUseCase = new ExportIconThemeUseCase(iconThemeRepository, logger);
  const importMarketplaceArtifactUseCase = new ImportMarketplaceArtifactUseCase(createThemeUseCase, createIconThemeUseCase, logger);
  const importLocalAppearanceExtensionUseCase = new ImportLocalAppearanceExtensionUseCase(
    packageInstaller as any,
    upsertInstalledAppearanceExtensionUseCase,
    logger,
  );
  const installMarketplaceAppearanceExtensionUseCase = new InstallMarketplaceAppearanceExtensionUseCase(
    catalog,
    listInstalledAppearanceExtensionsUseCase,
    upsertInstalledAppearanceExtensionUseCase,
    logger,
  );

  return {
    listThemes: () => listThemesUseCase.execute(),
    listIconThemes: () => listIconThemesUseCase.execute(),
    listInstalledAppearanceExtensions: () => listInstalledAppearanceExtensionsUseCase.execute(),
    listMarketplaceAppearanceExtensions: (input?: any) => listMarketplaceAppearanceExtensionsUseCase.execute(input),
    upsertInstalledAppearanceExtension: (extension: any) => upsertInstalledAppearanceExtensionUseCase.execute(extension),
    listAvailableIconThemes: () => listAvailableIconThemesUseCase.execute(),
    listAvailableColorThemes: () => listAvailableColorThemesUseCase.execute(),
    listAvailableProductIconThemes: () => listAvailableProductIconThemesUseCase.execute(),
    getActiveAppearance: () => getActiveAppearanceUseCase.execute(),
    createTheme: (data: any) => createThemeUseCase.execute(data),
    updateTheme: (data: any) => updateThemeUseCase.execute(data),
    deleteTheme: (id: string) => deleteThemeUseCase.execute(id),
    createIconTheme: (data: any) => createIconThemeUseCase.execute(data),
    updateIconTheme: (data: any) => updateIconThemeUseCase.execute(data),
    deleteIconTheme: (id: string) => deleteIconThemeUseCase.execute(id),
    applyTheme: (id: string) => applyThemeUseCase.execute(id),
    resetTheme: () => resetThemeUseCase.execute(),
    applyIconTheme: (id: string) => applyIconThemeUseCase.execute(id),
    resetIconTheme: () => resetIconThemeUseCase.execute(),
    updateWorkspacePreferences: (data: any) => updateWorkspacePreferencesUseCase.execute(data),
    getAppearanceSettings: () => getAppearanceSettingsUseCase.execute(),
    updateAppearanceSettings: (data: any) => updateAppearanceSettingsUseCase.execute(data),
    resetAppearanceSettings: () => resetAppearanceSettingsUseCase.execute(),
    getEffectiveIconThemeForSpace: (space: any) => getEffectiveIconThemeForSpaceUseCase.execute(space),
    getEffectiveColorTheme: () => getEffectiveColorThemeUseCase.execute(),
    getEffectiveProductIconTheme: () => getEffectiveProductIconThemeUseCase.execute(),
    resolveIcon: (input: any) => resolveIconUseCase.execute(input),
    resolveIcons: (input: any) => resolveIconsUseCase.execute(input),
    exportTheme: (id: string) => exportThemeUseCase.execute(id),
    exportIconTheme: (id: string) => exportIconThemeUseCase.execute(id),
    importMarketplaceArtifact: (artifact: never, sourceListingId?: string | null) => importMarketplaceArtifactUseCase.execute(artifact, sourceListingId),
    importLocalAppearanceExtension: (input: any) => importLocalAppearanceExtensionUseCase.execute(input),
    installMarketplaceAppearanceExtension: (input: any) => installMarketplaceAppearanceExtensionUseCase.execute(input),
  };
}
