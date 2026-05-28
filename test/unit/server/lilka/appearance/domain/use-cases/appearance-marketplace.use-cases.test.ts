import { describe, expect, test } from 'bun:test';
import { BUILTIN_COLOR_THEME_ID, type MarketplaceAppearanceExtension } from '@/server/shared/schemas/appearance-schemas';
import { createAppearanceService } from '../../../../../../utils/appearance-service.factory';

const localCatalogExtensions: MarketplaceAppearanceExtension[] = [
  {
    id: 'lilka.catalog-crisp-appearance',
    name: 'catalog-crisp-appearance',
    displayName: 'Crisp Appearance Pack',
    publisher: 'lilka',
    description: 'Graphite color theme with crisp workspace file icons.',
    version: '1.0.0',
    source: 'local-catalog',
    categories: ['icon-theme', 'color-theme'],
    compatible: true,
    installed: false,
    installable: true,
  },
  {
    id: 'lilka.catalog-amber-appearance',
    name: 'catalog-amber-appearance',
    displayName: 'Amber Warm Pack',
    publisher: 'lilka',
    description: 'Warm amber-toned dark color theme.',
    version: '1.0.0',
    source: 'local-catalog',
    categories: ['color-theme'],
    compatible: true,
    installed: false,
    installable: true,
  },
  {
    id: 'open-vsx.catppuccin-icons',
    name: 'catppuccin-icons',
    displayName: 'Catppuccin Icons',
    publisher: 'Catppuccin',
    source: 'open-vsx',
    categories: ['icon-theme'],
    compatible: true,
    installed: false,
    installable: false,
    installUnavailableReason: 'Coming soon — Open VSX adapter',
  },
  {
    id: 'lilka-marketplace.neon-nights',
    name: 'neon-nights',
    displayName: 'Neon Nights',
    publisher: 'Lilka Community',
    source: 'lilka-marketplace',
    categories: ['color-theme'],
    compatible: true,
    installed: false,
    installable: false,
    installUnavailableReason: 'Coming soon — Lilka Marketplace',
  },
  {
    id: 'lilka-marketplace.product-icons-rounded',
    name: 'product-icons-rounded',
    displayName: 'Rounded Product Icons',
    publisher: 'Lilka Community',
    source: 'lilka-marketplace',
    categories: ['product-icon-theme'],
    compatible: false,
    installed: false,
    installable: false,
    installUnavailableReason: 'Incompatible',
  },
];

describe('Appearance marketplace use cases', () => {
  test('lists marketplace extensions from catalog port', async () => {
    const service = createAppearanceService({}, { listAppearanceExtensions: async () => localCatalogExtensions });
    const extensions = await service.listMarketplaceAppearanceExtensions();

    expect(extensions.length).toBe(localCatalogExtensions.length);
    expect(extensions.map((ext) => ext.id)).toEqual(localCatalogExtensions.map((ext) => ext.id));
  });

  test('marketplace extensions reflect installed state from registry', async () => {
    const service = createAppearanceService({}, { listAppearanceExtensions: async () => localCatalogExtensions });

    await service.upsertInstalledAppearanceExtension({
      id: 'lilka.catalog-crisp-appearance',
      publisher: 'lilka',
      name: 'catalog-crisp-appearance',
      version: '1.0.0',
      source: 'local-catalog',
      iconThemes: [],
      colorThemes: [],
      productIconThemes: [],
      enabled: true,
    });

    const extensions = await service.listMarketplaceAppearanceExtensions();
    const crisp = extensions.find((ext) => ext.id === 'lilka.catalog-crisp-appearance');

    expect(crisp?.installed).toBe(true);
    expect(crisp?.installable).toBe(false);
  });

  test('filter=all returns all marketplace extensions', async () => {
    const service = createAppearanceService({}, { listAppearanceExtensions: async () => localCatalogExtensions });
    const extensions = await service.listMarketplaceAppearanceExtensions({ filter: 'all' });

    expect(extensions.length).toBe(localCatalogExtensions.length);
  });

  test('filter=icon-theme returns only icon theme extensions', async () => {
    const service = createAppearanceService({}, { listAppearanceExtensions: async () => localCatalogExtensions });
    const extensions = await service.listMarketplaceAppearanceExtensions({ filter: 'icon-theme' });

    expect(extensions.length).toBeGreaterThanOrEqual(1);
    for (const ext of extensions) {
      expect(ext.categories.includes('icon-theme')).toBe(true);
    }
  });

  test('filter=color-theme returns only color theme extensions', async () => {
    const service = createAppearanceService({}, { listAppearanceExtensions: async () => localCatalogExtensions });
    const extensions = await service.listMarketplaceAppearanceExtensions({ filter: 'color-theme' });

    expect(extensions.length).toBeGreaterThanOrEqual(1);
    for (const ext of extensions) {
      expect(ext.categories.includes('color-theme')).toBe(true);
    }
  });

  test('filter=compatible returns only compatible extensions', async () => {
    const service = createAppearanceService({}, { listAppearanceExtensions: async () => localCatalogExtensions });
    const extensions = await service.listMarketplaceAppearanceExtensions({ filter: 'compatible' });

    expect(extensions.length).toBeGreaterThanOrEqual(1);
    for (const ext of extensions) {
      expect(ext.compatible).toBe(true);
    }
    expect(extensions.find((ext) => ext.id === 'lilka-marketplace.product-icons-rounded')).toBeUndefined();
  });

  test('filter=installed returns only installed extensions', async () => {
    const service = createAppearanceService({}, { listAppearanceExtensions: async () => localCatalogExtensions });

    await service.upsertInstalledAppearanceExtension({
      id: 'lilka.catalog-amber-appearance',
      publisher: 'lilka',
      name: 'catalog-amber-appearance',
      version: '1.0.0',
      source: 'local-catalog',
      iconThemes: [],
      colorThemes: [],
      productIconThemes: [],
      enabled: true,
    });

    const extensions = await service.listMarketplaceAppearanceExtensions({ filter: 'installed' });

    expect(extensions.length).toBe(1);
    expect(extensions[0].id).toBe('lilka.catalog-amber-appearance');
    expect(extensions[0].installed).toBe(true);
  });

  test('installs local-catalog extension through marketplace catalog port', async () => {
    const installedExtension = {
      id: 'lilka.catalog-crisp-appearance',
      publisher: 'lilka',
      name: 'catalog-crisp-appearance',
      version: '1.0.0',
      displayName: 'Crisp Appearance Pack',
      source: 'local-catalog' as const,
      iconThemes: [{ id: 'lilka.catalog-crisp-icons', label: 'Crisp Icons', sourceExtensionId: 'lilka.catalog-crisp-appearance', capabilities: {} }],
      colorThemes: [
        { id: 'lilka.catalog-graphite-color', label: 'Graphite Console', sourceExtensionId: 'lilka.catalog-crisp-appearance', uiTheme: 'vs-dark' as const },
      ],
      productIconThemes: [],
      enabled: true,
    };

    const service = createAppearanceService(
      {},
      {
        listAppearanceExtensions: async () => localCatalogExtensions,
        findInstallCandidate: async (id) =>
          id === 'lilka.catalog-crisp-appearance' ? { extension: localCatalogExtensions[0], installedExtension, warnings: [] } : null,
      },
    );

    const result = await service.installMarketplaceAppearanceExtension({ id: 'lilka.catalog-crisp-appearance' });

    expect(result.extension.id).toBe('lilka.catalog-crisp-appearance');
    expect(result.extension.enabled).toBe(true);

    const installed = await service.listInstalledAppearanceExtensions();
    expect(installed.map((ext) => ext.id)).toContain('lilka.catalog-crisp-appearance');
  });

  test('rejects install of incompatible marketplace extension', async () => {
    const service = createAppearanceService(
      {},
      {
        listAppearanceExtensions: async () => localCatalogExtensions,
        findInstallCandidate: async (id) =>
          id === 'lilka-marketplace.product-icons-rounded' ? { extension: localCatalogExtensions.find((ext) => ext.id === id)!, warnings: [] } : null,
      },
    );

    await expect(service.installMarketplaceAppearanceExtension({ id: 'lilka-marketplace.product-icons-rounded' })).rejects.toThrow('Incompatible');
  });

  test('rejects install of non-installable marketplace extension', async () => {
    const service = createAppearanceService(
      {},
      {
        listAppearanceExtensions: async () => localCatalogExtensions,
        findInstallCandidate: async (id) =>
          id === 'open-vsx.catppuccin-icons' ? { extension: localCatalogExtensions.find((ext) => ext.id === id)!, warnings: [] } : null,
      },
    );

    await expect(service.installMarketplaceAppearanceExtension({ id: 'open-vsx.catppuccin-icons' })).rejects.toThrow('Coming soon');
  });

  test('returns already-installed warning when extension is already installed', async () => {
    const staleExtension = {
      id: 'lilka.catalog-crisp-appearance',
      publisher: 'lilka',
      name: 'catalog-crisp-appearance',
      version: '1.0.0',
      source: 'local-catalog' as const,
      iconThemes: [],
      colorThemes: [],
      productIconThemes: [],
      enabled: true,
    };
    const refreshedExtension = {
      ...staleExtension,
      displayName: 'Crisp Appearance Pack',
      iconThemes: [{ id: 'lilka.catalog-crisp-icons', label: 'Crisp Icons', sourceExtensionId: 'lilka.catalog-crisp-appearance', capabilities: {} }],
    };

    const service = createAppearanceService(
      {},
      {
        listAppearanceExtensions: async () => localCatalogExtensions,
        findInstallCandidate: async () => ({ extension: localCatalogExtensions[0], installedExtension: refreshedExtension, warnings: [] }),
      },
    );

    await service.upsertInstalledAppearanceExtension(staleExtension);
    const result = await service.installMarketplaceAppearanceExtension({ id: 'lilka.catalog-crisp-appearance' });
    const installed = await service.listInstalledAppearanceExtensions();

    expect(result.warnings).toContain('Appearance extension is already installed.');
    expect(result.extension.displayName).toBe('Crisp Appearance Pack');
    expect(installed.find((extension) => extension.id === 'lilka.catalog-crisp-appearance')?.iconThemes).toHaveLength(1);
  });

  test('rejects install when extension is not found in catalog', async () => {
    const service = createAppearanceService(
      {},
      {
        listAppearanceExtensions: async () => localCatalogExtensions,
        findInstallCandidate: async () => null,
      },
    );

    await expect(service.installMarketplaceAppearanceExtension({ id: 'nonexistent.extension' })).rejects.toThrow('not found');
  });

  test('marketplace is separate from installed registry', async () => {
    const service = createAppearanceService({}, { listAppearanceExtensions: async () => localCatalogExtensions });

    const marketplace = await service.listMarketplaceAppearanceExtensions();
    const installed = await service.listInstalledAppearanceExtensions();

    const marketplaceIds = new Set(marketplace.map((ext) => ext.id));
    const installedIds = new Set(installed.map((ext) => ext.id));

    expect(marketplaceIds.has(BUILTIN_COLOR_THEME_ID)).toBe(false);
    expect(installedIds.has('lilka.builtin')).toBe(true);
  });
});
