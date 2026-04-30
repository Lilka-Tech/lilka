import { describe, expect, test } from 'bun:test';
import { LocalAppearanceMarketplaceCatalogAdapter } from '@/server/lilka/appearance/outbound/adapters/local-appearance-marketplace-catalog.adapter';

function createAdapter() {
  const logger = { info: () => undefined, error: () => undefined };
  return new LocalAppearanceMarketplaceCatalogAdapter(logger as never);
}

describe('LocalAppearanceMarketplaceCatalogAdapter', () => {
  test('lists all catalog extensions', async () => {
    const adapter = createAdapter();
    const extensions = await adapter.listAppearanceExtensions();

    expect(extensions.length).toBeGreaterThanOrEqual(3);
    expect(extensions.every((ext) => ext.id && ext.name && ext.displayName)).toBe(true);
  });

  test('returns copies of catalog entries to prevent mutation', async () => {
    const adapter = createAdapter();
    const first = await adapter.listAppearanceExtensions();
    const second = await adapter.listAppearanceExtensions();

    expect(first).toEqual(second);
    expect(first[0]).not.toBe(second[0]);
  });

  test('includes local-catalog installable extensions', async () => {
    const adapter = createAdapter();
    const extensions = await adapter.listAppearanceExtensions();
    const localInstallable = extensions.filter((ext) => ext.source === 'local-catalog' && ext.installable);

    expect(localInstallable.length).toBeGreaterThanOrEqual(1);
    for (const ext of localInstallable) {
      expect(ext.compatible).toBe(true);
    }
  });

  test('does not include open-vsx entries (served by dedicated adapter)', async () => {
    const adapter = createAdapter();
    const extensions = await adapter.listAppearanceExtensions();
    const openVsx = extensions.filter((ext) => ext.source === 'open-vsx');

    expect(openVsx.length).toBe(0);
  });

  test('does not include lilka-marketplace entries (served by dedicated adapter)', async () => {
    const adapter = createAdapter();
    const extensions = await adapter.listAppearanceExtensions();
    const lilkaMarketplace = extensions.filter((ext) => ext.source === 'lilka-marketplace');

    expect(lilkaMarketplace.length).toBe(0);
  });

  test('every extension has at least one category', async () => {
    const adapter = createAdapter();
    const extensions = await adapter.listAppearanceExtensions();

    for (const ext of extensions) {
      expect(ext.categories.length).toBeGreaterThanOrEqual(1);
    }
  });

  test('contains both icon-theme and color-theme categories across catalog', async () => {
    const adapter = createAdapter();
    const extensions = await adapter.listAppearanceExtensions();
    const allCategories = new Set(extensions.flatMap((ext) => ext.categories));

    expect(allCategories.has('icon-theme')).toBe(true);
    expect(allCategories.has('color-theme')).toBe(true);
  });

  test('contains only local-catalog source type', async () => {
    const adapter = createAdapter();
    const extensions = await adapter.listAppearanceExtensions();
    const allSources = new Set(extensions.map((ext) => ext.source));

    expect(allSources.has('local-catalog')).toBe(true);
    expect(allSources.size).toBe(1);
  });

  test('findInstallCandidate returns candidate for installable local extension', async () => {
    const adapter = createAdapter();
    const extensions = await adapter.listAppearanceExtensions();
    const installable = extensions.find((ext) => ext.installable);

    expect(installable).toBeDefined();
    const candidate = await adapter.findInstallCandidate(installable!.id);

    expect(candidate).not.toBeNull();
    expect(candidate!.extension.id).toBe(installable!.id);
    expect(candidate!.installedExtension).toBeDefined();
    expect(candidate!.installedExtension!.id).toBe(installable!.id);
    expect(candidate!.installedExtension!.enabled).toBe(true);
  });

  test('findInstallCandidate returns null for ids not in local catalog', async () => {
    const adapter = createAdapter();
    const candidate = await adapter.findInstallCandidate('open-vsx.some-extension');

    expect(candidate).toBeNull();
  });

  test('findInstallCandidate returns null for unknown id', async () => {
    const adapter = createAdapter();
    const candidate = await adapter.findInstallCandidate('nonexistent.extension');

    expect(candidate).toBeNull();
  });

  test('installable extensions have matching InstalledAppearanceExtension with themes', async () => {
    const adapter = createAdapter();
    const extensions = await adapter.listAppearanceExtensions();
    const installable = extensions.filter((ext) => ext.installable);

    for (const ext of installable) {
      const candidate = await adapter.findInstallCandidate(ext.id);
      expect(candidate).not.toBeNull();
      expect(candidate!.installedExtension).toBeDefined();

      const installed = candidate!.installedExtension!;
      const hasIconThemes = ext.categories.includes('icon-theme');
      const hasColorThemes = ext.categories.includes('color-theme');

      if (hasIconThemes) expect(installed.iconThemes.length).toBeGreaterThanOrEqual(1);
      if (hasColorThemes) expect(installed.colorThemes.length).toBeGreaterThanOrEqual(1);
    }
  });

  test('all extension ids are unique', async () => {
    const adapter = createAdapter();
    const extensions = await adapter.listAppearanceExtensions();
    const ids = extensions.map((ext) => ext.id);
    const uniqueIds = new Set(ids);

    expect(uniqueIds.size).toBe(ids.length);
  });
});
