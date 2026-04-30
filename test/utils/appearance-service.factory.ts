import type { AppearanceMarketplaceCatalogContract } from '@/server/lilka/appearance/domain/contracts/appearance-marketplace-catalog.contract';
import type { AppearanceRepository } from '@/server/lilka/appearance/domain/repositories/appearance.repository';
import { AppearanceBuiltInRegistryService } from '@/server/lilka/appearance/domain/services/appearance-built-in-registry.service';
import { AppearanceColorThemeResolverService } from '@/server/lilka/appearance/domain/services/appearance-color-theme-resolver.service';
import { AppearanceIconThemeResolverService } from '@/server/lilka/appearance/domain/services/appearance-icon-theme-resolver.service';
import { AppearanceService } from '@/server/lilka/appearance/domain/use-cases/appearance.service';
import { BUILTIN_COLOR_THEME_ID, BUILTIN_ICON_THEME_ID } from '@/server/shared/schemas/appearance-schemas';

export function createAppearanceService(overrides: Partial<AppearanceRepository> = {}, marketplaceCatalog: Partial<AppearanceMarketplaceCatalogContract> = {}) {
  const installedExtensions: unknown[] = [];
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
    listIconThemes: async () => [],
    listThemes: async () => [],
    findThemeById: async () => null,
    findIconThemeById: async () => null,
    createExtension: (extension: unknown) => extension,
    saveExtension: async (extension: unknown) => {
      const nextExtension = extension as { id: string };
      const existingIndex = installedExtensions.findIndex((item) => (item as { id: string }).id === nextExtension.id);
      if (existingIndex >= 0) installedExtensions[existingIndex] = extension;
      else installedExtensions.push(extension);
      return extension;
    },
    ...overrides,
  } as unknown as AppearanceRepository;

  const logger = { info: () => undefined, error: () => undefined };

  return new AppearanceService(
    repository,
    new AppearanceBuiltInRegistryService(),
    new AppearanceColorThemeResolverService(),
    new AppearanceIconThemeResolverService(),
    { installLocalPackage: async () => ({ extension: {} as never, warnings: [] }) },
    {
      listAppearanceExtensions: async () => [],
      findInstallCandidate: async () => null,
      ...marketplaceCatalog,
    },
    logger as never,
  );
}
