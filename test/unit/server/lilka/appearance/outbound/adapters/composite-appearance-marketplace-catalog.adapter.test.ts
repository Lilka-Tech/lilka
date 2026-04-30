import { describe, expect, test } from 'bun:test';
import type { AppearanceMarketplaceCatalogContract } from '@/server/lilka/appearance/domain/contracts/appearance-marketplace-catalog.contract';
import { CompositeAppearanceMarketplaceCatalogAdapter } from '@/server/lilka/appearance/outbound/adapters/composite-appearance-marketplace-catalog.adapter';
import type { MarketplaceAppearanceExtension } from '@/server/shared/schemas/appearance-schemas';

const logger = { info: () => undefined, error: () => undefined } as never;

function createMockSource(extensions: MarketplaceAppearanceExtension[]): AppearanceMarketplaceCatalogContract {
  return {
    listAppearanceExtensions: async () => extensions.map((ext) => ({ ...ext })),
    findInstallCandidate: async (id: string) => {
      const ext = extensions.find((e) => e.id === id);
      return ext ? { extension: { ...ext }, warnings: [] } : null;
    },
  } satisfies Record<keyof AppearanceMarketplaceCatalogContract, unknown> as AppearanceMarketplaceCatalogContract;
}

function createFailingSource(): AppearanceMarketplaceCatalogContract {
  return {
    listAppearanceExtensions: async () => {
      throw new Error('Source unavailable');
    },
    findInstallCandidate: async () => {
      throw new Error('Source unavailable');
    },
  } satisfies Record<keyof AppearanceMarketplaceCatalogContract, unknown> as AppearanceMarketplaceCatalogContract;
}

const localExtension: MarketplaceAppearanceExtension = {
  id: 'local.theme-a',
  name: 'theme-a',
  displayName: 'Theme A',
  publisher: 'local',
  source: 'local-catalog',
  categories: ['color-theme'],
  compatible: true,
  installed: false,
  installable: true,
};

const openVsxExtension: MarketplaceAppearanceExtension = {
  id: 'openvsx.theme-b',
  name: 'theme-b',
  displayName: 'Theme B',
  publisher: 'openvsx',
  source: 'open-vsx',
  categories: ['icon-theme'],
  compatible: true,
  installed: false,
  installable: false,
  installUnavailableReason: 'Coming soon',
};

const duplicateExtension: MarketplaceAppearanceExtension = {
  id: 'local.theme-a',
  name: 'theme-a-duplicate',
  displayName: 'Theme A Duplicate',
  publisher: 'other',
  source: 'lilka-marketplace',
  categories: ['color-theme'],
  compatible: true,
  installed: false,
  installable: false,
};

describe('CompositeAppearanceMarketplaceCatalogAdapter', () => {
  test('aggregates extensions from multiple sources', async () => {
    const composite = new CompositeAppearanceMarketplaceCatalogAdapter([createMockSource([localExtension]), createMockSource([openVsxExtension])], logger);

    const extensions = await composite.listAppearanceExtensions();

    expect(extensions).toHaveLength(2);
    expect(extensions.map((ext) => ext.id)).toEqual(['local.theme-a', 'openvsx.theme-b']);
  });

  test('deduplicates extensions by id across sources', async () => {
    const composite = new CompositeAppearanceMarketplaceCatalogAdapter(
      [createMockSource([localExtension]), createMockSource([duplicateExtension, openVsxExtension])],
      logger,
    );

    const extensions = await composite.listAppearanceExtensions();

    expect(extensions).toHaveLength(2);
    const themeA = extensions.find((ext) => ext.id === 'local.theme-a');
    expect(themeA?.publisher).toBe('local');
  });

  test('handles failing source gracefully and returns results from healthy sources', async () => {
    const composite = new CompositeAppearanceMarketplaceCatalogAdapter([createFailingSource(), createMockSource([localExtension])], logger);

    const extensions = await composite.listAppearanceExtensions();

    expect(extensions).toHaveLength(1);
    expect(extensions[0].id).toBe('local.theme-a');
  });

  test('returns empty list when all sources fail', async () => {
    const composite = new CompositeAppearanceMarketplaceCatalogAdapter([createFailingSource(), createFailingSource()], logger);

    const extensions = await composite.listAppearanceExtensions();

    expect(extensions).toHaveLength(0);
  });

  test('returns empty list when no sources are provided', async () => {
    const composite = new CompositeAppearanceMarketplaceCatalogAdapter([], logger);

    const extensions = await composite.listAppearanceExtensions();

    expect(extensions).toHaveLength(0);
  });

  test('findInstallCandidate searches sources in order and returns first match', async () => {
    const composite = new CompositeAppearanceMarketplaceCatalogAdapter([createMockSource([localExtension]), createMockSource([openVsxExtension])], logger);

    const candidate = await composite.findInstallCandidate('local.theme-a');

    expect(candidate).not.toBeNull();
    expect(candidate!.extension.id).toBe('local.theme-a');
  });

  test('findInstallCandidate returns null when no source has the extension', async () => {
    const composite = new CompositeAppearanceMarketplaceCatalogAdapter([createMockSource([localExtension])], logger);

    const candidate = await composite.findInstallCandidate('nonexistent.extension');

    expect(candidate).toBeNull();
  });

  test('findInstallCandidate skips failing sources and continues searching', async () => {
    const composite = new CompositeAppearanceMarketplaceCatalogAdapter([createFailingSource(), createMockSource([localExtension])], logger);

    const candidate = await composite.findInstallCandidate('local.theme-a');

    expect(candidate).not.toBeNull();
    expect(candidate!.extension.id).toBe('local.theme-a');
  });
});
