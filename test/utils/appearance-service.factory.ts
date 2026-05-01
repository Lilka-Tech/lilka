import type { AppearanceMarketplaceCatalogContract } from '@/server/lilka/appearance/domain/contracts/appearance-marketplace-catalog.contract';
import type { AppearanceRepository } from '@/server/lilka/appearance/domain/repositories/appearance.repository';
import { AppearanceBuiltInRegistryService } from '@/server/lilka/appearance/domain/services/appearance-built-in-registry.service';
import { AppearanceColorThemeResolverService } from '@/server/lilka/appearance/domain/services/appearance-color-theme-resolver.service';
import { AppearanceIconThemeResolverService } from '@/server/lilka/appearance/domain/services/appearance-icon-theme-resolver.service';
import { AppearanceIconThemeSafetyService } from '@/server/lilka/appearance/domain/services/appearance-icon-theme-safety.service';
import { AppearanceService } from '@/server/lilka/appearance/domain/use-cases/appearance.service';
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

export function createAppearanceService(overrides: Partial<AppearanceRepository> = {}, marketplaceCatalog: Partial<AppearanceMarketplaceCatalogContract> = {}) {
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
    codePanelPlacement: 'bottom' as const,
  };

  const repository = {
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
  } as unknown as AppearanceRepository;

  const logger = { info: () => undefined, error: () => undefined, warn: () => undefined, debug: () => undefined } as never;
  const builtInRegistry = new AppearanceBuiltInRegistryService();
  const colorThemeResolver = new AppearanceColorThemeResolverService();
  const iconThemeResolver = new AppearanceIconThemeResolverService();
  const iconThemeSafety = new AppearanceIconThemeSafetyService();
  const packageInstaller = { installLocalPackage: async () => ({ extension: {} as never, warnings: [] }) };
  const catalog = {
    listAppearanceExtensions: async () => [],
    findInstallCandidate: async () => null,
    ...marketplaceCatalog,
  } as AppearanceMarketplaceCatalogContract;
  const installedAssetHydrator = new AppearanceInstalledAssetHydratorAdapter(logger);

  const listThemesUseCase = new ListThemesUseCase(repository, logger);
  const listIconThemesUseCase = new ListIconThemesUseCase(repository, logger);
  const listInstalledAppearanceExtensionsUseCase = new ListInstalledAppearanceExtensionsUseCase(repository, builtInRegistry, logger);
  const listMarketplaceAppearanceExtensionsUseCase = new ListMarketplaceAppearanceExtensionsUseCase(catalog, listInstalledAppearanceExtensionsUseCase, logger);
  const upsertInstalledAppearanceExtensionUseCase = new UpsertInstalledAppearanceExtensionUseCase(repository, logger);
  const listAvailableIconThemesUseCase = new ListAvailableIconThemesUseCase(repository, builtInRegistry, logger);
  const listAvailableColorThemesUseCase = new ListAvailableColorThemesUseCase(repository, builtInRegistry, logger);
  const listAvailableProductIconThemesUseCase = new ListAvailableProductIconThemesUseCase(repository, logger);
  const getActiveAppearanceUseCase = new GetActiveAppearanceUseCase(repository, logger);
  const applyThemeUseCase = new ApplyThemeUseCase(repository, listAvailableColorThemesUseCase, logger);
  const resetThemeUseCase = new ResetThemeUseCase(repository, logger);
  const applyIconThemeUseCase = new ApplyIconThemeUseCase(repository, listAvailableIconThemesUseCase, logger);
  const resetIconThemeUseCase = new ResetIconThemeUseCase(repository, logger);
  const createThemeUseCase = new CreateThemeUseCase(repository, applyThemeUseCase, logger);
  const updateThemeUseCase = new UpdateThemeUseCase(repository, applyThemeUseCase, logger);
  const deleteThemeUseCase = new DeleteThemeUseCase(repository, logger);
  const createIconThemeUseCase = new CreateIconThemeUseCase(repository, iconThemeSafety, applyIconThemeUseCase, logger);
  const updateIconThemeUseCase = new UpdateIconThemeUseCase(repository, iconThemeSafety, applyIconThemeUseCase, logger);
  const deleteIconThemeUseCase = new DeleteIconThemeUseCase(repository, logger);
  const updateWorkspacePreferencesUseCase = new UpdateWorkspacePreferencesUseCase(repository, logger);
  const getAppearanceSettingsUseCase = new GetAppearanceSettingsUseCase(repository, logger);
  const updateAppearanceSettingsUseCase = new UpdateAppearanceSettingsUseCase(repository, logger);
  const resetAppearanceSettingsUseCase = new ResetAppearanceSettingsUseCase(repository, logger);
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
  const resolveIconUseCase = new ResolveIconUseCase(getEffectiveIconThemeForSpaceUseCase, iconThemeResolver, installedAssetHydrator, repository, logger);
  const resolveIconsUseCase = new ResolveIconsUseCase(getEffectiveIconThemeForSpaceUseCase, iconThemeResolver, installedAssetHydrator, repository, logger);
  const exportThemeUseCase = new ExportThemeUseCase(repository, logger);
  const exportIconThemeUseCase = new ExportIconThemeUseCase(repository, logger);
  const importMarketplaceArtifactUseCase = new ImportMarketplaceArtifactUseCase(createThemeUseCase, createIconThemeUseCase, logger);
  const importLocalAppearanceExtensionUseCase = new ImportLocalAppearanceExtensionUseCase(
    packageInstaller as never,
    upsertInstalledAppearanceExtensionUseCase,
    logger,
  );
  const installMarketplaceAppearanceExtensionUseCase = new InstallMarketplaceAppearanceExtensionUseCase(
    catalog,
    listInstalledAppearanceExtensionsUseCase,
    upsertInstalledAppearanceExtensionUseCase,
    logger,
  );

  return new AppearanceService(
    listThemesUseCase,
    listIconThemesUseCase,
    listInstalledAppearanceExtensionsUseCase,
    listMarketplaceAppearanceExtensionsUseCase,
    upsertInstalledAppearanceExtensionUseCase,
    listAvailableIconThemesUseCase,
    listAvailableColorThemesUseCase,
    listAvailableProductIconThemesUseCase,
    getActiveAppearanceUseCase,
    createThemeUseCase,
    updateThemeUseCase,
    deleteThemeUseCase,
    createIconThemeUseCase,
    updateIconThemeUseCase,
    deleteIconThemeUseCase,
    applyThemeUseCase,
    resetThemeUseCase,
    applyIconThemeUseCase,
    resetIconThemeUseCase,
    updateWorkspacePreferencesUseCase,
    getAppearanceSettingsUseCase,
    updateAppearanceSettingsUseCase,
    resetAppearanceSettingsUseCase,
    getEffectiveIconThemeForSpaceUseCase,
    getEffectiveColorThemeUseCase,
    getEffectiveProductIconThemeUseCase,
    resolveIconUseCase,
    resolveIconsUseCase,
    exportThemeUseCase,
    exportIconThemeUseCase,
    importMarketplaceArtifactUseCase,
    importLocalAppearanceExtensionUseCase,
    installMarketplaceAppearanceExtensionUseCase,
  );
}
