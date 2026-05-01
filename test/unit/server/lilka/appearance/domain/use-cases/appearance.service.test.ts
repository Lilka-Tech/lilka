import { afterEach, describe, expect, test } from 'bun:test';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { UpdateAppearanceSettingsInput } from '@/server/lilka/appearance/domain/dtos/appearance.dto';
import { BUILTIN_COLOR_THEME_ID, BUILTIN_ICON_THEME_ID, type MarketplaceAppearanceExtension } from '@/server/shared/schemas/appearance-schemas';
import { createAppearanceService } from '../../../../../../utils/appearance-service.factory';

const createdRoots: string[] = [];

async function createInstalledExtensionRoot(files: Record<string, string>): Promise<string> {
  const root = path.join(tmpdir(), `lilka-appearance-installed-test-${crypto.randomUUID()}`);
  createdRoots.push(root);
  for (const [relativePath, content] of Object.entries(files)) {
    const target = path.join(root, relativePath);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content);
  }
  return root;
}

afterEach(async () => {
  await Promise.all(createdRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe('AppearanceService', () => {
  test('returns built-in registry entries as available themes', async () => {
    const service = createAppearanceService();

    const iconThemes = await service.listAvailableIconThemes();
    const colorThemes = await service.listAvailableColorThemes();

    expect(iconThemes.map((theme) => theme.id)).toContain(BUILTIN_ICON_THEME_ID);
    expect(colorThemes.map((theme) => theme.id)).toContain(BUILTIN_COLOR_THEME_ID);
  });

  test('registers installed visual extensions and exposes their themes', async () => {
    const service = createAppearanceService();

    await service.upsertInstalledAppearanceExtension({
      id: 'publisher.theme-pack',
      publisher: 'publisher',
      name: 'theme-pack',
      version: '1.2.3',
      displayName: 'Theme Pack',
      source: 'open-vsx',
      iconThemes: [
        {
          id: 'publisher.icons',
          label: 'Publisher Icons',
          sourceExtensionId: 'publisher.theme-pack',
          capabilities: {
            fileIcons: true,
            folderIcons: true,
            svg: true,
          },
        },
      ],
      colorThemes: [
        {
          id: 'publisher.dark',
          label: 'Publisher Dark',
          sourceExtensionId: 'publisher.theme-pack',
          uiTheme: 'vs-dark',
        },
      ],
      productIconThemes: [
        {
          id: 'publisher.product-icons',
          label: 'Publisher Product Icons',
          sourceExtensionId: 'publisher.theme-pack',
        },
      ],
      installedPath: '/extensions/publisher.theme-pack',
      enabled: true,
    });

    const extensions = await service.listInstalledAppearanceExtensions();
    const iconThemes = await service.listAvailableIconThemes();
    const colorThemes = await service.listAvailableColorThemes();
    const productIconThemes = await service.listAvailableProductIconThemes();

    expect(extensions.map((extension) => extension.id)).toContain('publisher.theme-pack');
    expect(iconThemes.map((theme) => theme.id)).toContain('publisher.icons');
    expect(colorThemes.map((theme) => theme.id)).toContain('publisher.dark');
    expect(productIconThemes.map((theme) => theme.id)).toContain('publisher.product-icons');
  });

  test('deduplicates installed extension themes by id', async () => {
    const service = createAppearanceService({
      listInstalledExtensions: async () =>
        [
          {
            id: 'first.extension',
            publisher: null,
            name: 'first-extension',
            version: null,
            displayName: null,
            source: 'open-vsx',
            iconThemes: [
              {
                id: 'duplicate.icons',
                label: 'Installed Icons',
                sourceExtensionId: 'first.extension',
                capabilities: {},
              },
            ],
            colorThemes: [
              {
                id: 'duplicate.color',
                label: 'Installed Color',
                sourceExtensionId: 'first.extension',
              },
            ],
            productIconThemes: [
              {
                id: 'duplicate.product',
                label: 'Installed Product Icons',
                sourceExtensionId: 'first.extension',
              },
            ],
            installedPath: null,
            enabled: true,
          },
          {
            id: 'second.extension',
            publisher: null,
            name: 'second-extension',
            version: null,
            displayName: null,
            source: 'open-vsx',
            iconThemes: [
              {
                id: 'duplicate.icons',
                label: 'Second Icons',
                sourceExtensionId: 'second.extension',
                capabilities: {},
              },
            ],
            colorThemes: [
              {
                id: 'duplicate.color',
                label: 'Second Color',
                sourceExtensionId: 'second.extension',
              },
            ],
            productIconThemes: [
              {
                id: 'duplicate.product',
                label: 'Second Product Icons',
                sourceExtensionId: 'second.extension',
              },
            ],
            installedPath: null,
            enabled: true,
          },
        ] as never,
    });

    const iconThemes = await service.listAvailableIconThemes();
    const colorThemes = await service.listAvailableColorThemes();
    const productIconThemes = await service.listAvailableProductIconThemes();

    expect(iconThemes.filter((theme) => theme.id === 'duplicate.icons')).toHaveLength(1);
    expect(colorThemes.filter((theme) => theme.id === 'duplicate.color')).toHaveLength(1);
    expect(productIconThemes.filter((theme) => theme.id === 'duplicate.product')).toHaveLength(1);
  });

  test('falls back to built-in icon theme for missing space override', async () => {
    const service = createAppearanceService({
      getOrCreatePreferences: async () =>
        ({
          id: 'settings',
          activeThemeId: null,
          activeIconThemeId: null,
          colorThemeId: 'missing-color',
          defaultIconThemeId: BUILTIN_ICON_THEME_ID,
          codeIconThemeId: 'missing-code-icons',
          coworkIconThemeId: null,
          productIconThemeId: null,
          workspaceNavPlacement: 'left',
          codeActivityPlacement: 'left',
          codeChatPlacement: 'right',
          codePanelPlacement: 'bottom',
        }) as never,
    });

    const effective = await service.getEffectiveIconThemeForSpace('code');

    expect(effective.id).toBe(BUILTIN_ICON_THEME_ID);
  });

  test('resolves selected VS Code color theme into Lilka tokens with default fallback', async () => {
    const service = createAppearanceService();

    await service.upsertInstalledAppearanceExtension({
      id: 'publisher.theme-pack',
      publisher: 'publisher',
      name: 'theme-pack',
      version: '1.0.0',
      displayName: 'Theme Pack',
      source: 'open-vsx',
      iconThemes: [],
      colorThemes: [
        {
          id: 'publisher.dark',
          label: 'Publisher Dark',
          sourceExtensionId: 'publisher.theme-pack',
          uiTheme: 'vs-dark',
          definition: {
            type: 'dark',
            colors: {
              'editor.background': '#101010',
              'editor.foreground': '#f5f5f5',
              'sideBar.background': '#181818',
              'button.background': '#8855ff',
              'panel.background': '#181818',
              'panel.border': '#333333',
            },
            tokenColors: [],
          },
        },
      ],
      productIconThemes: [],
      installedPath: '/extensions/publisher.theme-pack',
      enabled: true,
    });

    await service.updateAppearanceSettings({ colorThemeId: 'publisher.dark' });

    const resolved = await service.getEffectiveColorTheme();

    expect(resolved.id).toBe('publisher.dark');
    expect(resolved.tokens['--lk-bg']).toBe('#101010');
    expect(resolved.tokens['--lk-fg']).toBe('#f5f5f5');
    expect(resolved.tokens['--lk-bg-2']).toBe('#181818');
    expect(resolved.tokens['--lk-accent']).toBe('#8855ff');
    expect(resolved.tokens['--lk-border']).toBe('#333333');
    expect(resolved.tokens['--lk-panel']).toBe('#181818');
  });

  test('derives usable Lilka UI tokens from sparse VS Code color themes', async () => {
    const service = createAppearanceService();

    await service.upsertInstalledAppearanceExtension({
      id: 'dracula-theme.theme-dracula',
      publisher: 'dracula-theme',
      name: 'theme-dracula',
      version: '2.25.1',
      displayName: 'Dracula Theme Official',
      source: 'open-vsx',
      iconThemes: [],
      colorThemes: [
        {
          id: 'dracula-theme.theme-dracula.dracula-theme',
          label: 'Dracula Theme',
          sourceExtensionId: 'dracula-theme.theme-dracula',
          uiTheme: 'vs-dark',
          definition: {
            type: 'dark',
            colors: {
              'editor.background': '#282a36',
            },
            tokenColors: [],
          },
        },
      ],
      productIconThemes: [],
      installedPath: '/extensions/dracula-theme.theme-dracula',
      enabled: true,
    });

    await service.updateAppearanceSettings({ colorThemeId: 'dracula-theme.theme-dracula.dracula-theme' });

    const resolved = await service.getEffectiveColorTheme();

    expect(resolved.tokens['--lk-bg']).toBe('#282a36');
    expect(resolved.tokens['--lk-accent']).toBe('#bd93f9');
    expect(resolved.tokens['--lk-panel']).not.toBe('#282a36');
    expect(resolved.tokens['--lk-fg']).toBe('#e5e5e7');
  });

  test('preserves the active color theme when only icon settings are updated through the API input', async () => {
    const service = createAppearanceService();

    await service.upsertInstalledAppearanceExtension({
      id: 'publisher.theme-pack',
      publisher: 'publisher',
      name: 'theme-pack',
      version: '1.2.3',
      displayName: 'Theme Pack',
      source: 'open-vsx',
      iconThemes: [],
      colorThemes: [
        {
          id: 'publisher.dark',
          label: 'Publisher Dark',
          sourceExtensionId: 'publisher.theme-pack',
          uiTheme: 'vs-dark',
          definition: {
            type: 'dark',
            colors: {
              'editor.background': '#101010',
            },
            tokenColors: [],
          },
        },
      ],
      productIconThemes: [],
      installedPath: '/extensions/publisher.theme-pack',
      enabled: true,
    });

    await service.updateAppearanceSettings({ colorThemeId: 'publisher.dark' });
    await service.updateAppearanceSettings(
      UpdateAppearanceSettingsInput.parse({
        iconThemeBySpace: {
          default: BUILTIN_ICON_THEME_ID,
          code: BUILTIN_ICON_THEME_ID,
          cowork: BUILTIN_ICON_THEME_ID,
        },
      }),
    );

    const settings = await service.getAppearanceSettings();

    expect(settings.colorThemeId).toBe('publisher.dark');
  });

  test('resolves installed VS Code icon assets as SVG data URIs in batch', async () => {
    const installedPath = await createInstalledExtensionRoot({
      'icons/folder.svg': '<svg xmlns="http://www.w3.org/2000/svg"><path d="M1 1h10v10H1z"/></svg>',
    });
    const service = createAppearanceService();

    await service.upsertInstalledAppearanceExtension({
      id: 'open-vsx.miguelsolorio.symbols',
      publisher: 'miguelsolorio',
      name: 'symbols',
      version: '0.0.1',
      displayName: 'Symbols',
      source: 'open-vsx',
      iconThemes: [
        {
          id: 'open-vsx.miguelsolorio.symbols.symbols',
          label: 'Symbol Icons',
          path: 'icons/icons.json',
          sourceExtensionId: 'open-vsx.miguelsolorio.symbols',
          capabilities: {
            fileIcons: true,
            folderIcons: true,
            svg: true,
          },
          definition: {
            iconDefinitions: { folder: { iconPath: './folder.svg' } },
            folder: 'folder',
            fileExtensions: {},
            fileNames: {},
            folderNames: {},
            folderNamesExpanded: {},
            languageIds: {},
            fonts: [],
          },
        },
      ],
      colorThemes: [],
      productIconThemes: [],
      installedPath,
      enabled: true,
    });

    await service.updateAppearanceSettings({
      iconThemeBySpace: {
        default: BUILTIN_ICON_THEME_ID,
        code: 'open-vsx.miguelsolorio.symbols.symbols',
      },
    });

    const icons = await service.resolveIcons({
      icons: [{ space: 'code', kind: 'folder', name: 'src', path: '/workspace/src' }],
    });

    expect(icons).toHaveLength(1);
    expect(icons[0].type).toBe('svg');
    expect(icons[0].src).toStartWith('data:image/svg+xml;base64,');
  });

  test('creates and resolves local custom icon themes with inline SVG drawings', async () => {
    const service = createAppearanceService();
    const svgDataUri = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciLz4=';
    const pngDataUri = 'data:image/png;base64,iVBORw0KGgo=';

    const iconTheme = await service.createIconTheme({
      manifestVersion: '1.0',
      type: 'iconTheme',
      name: 'Inline Icons',
      description: 'Custom inline icon drawings',
      semver: '1.0.0',
      fileIcons: {},
      folderIcons: {},
      definition: {
        iconDefinitions: {
          file: { iconPath: svgDataUri },
          folder: { iconPath: svgDataUri },
          png: { iconPath: pngDataUri },
        },
        file: 'file',
        folder: 'folder',
        fileExtensions: {
          png: 'png',
        },
        fileNames: {},
        folderNames: {},
        folderNamesExpanded: {},
        languageIds: {},
        fonts: [],
      },
      fallback: {
        file: 'File',
        folder: 'Folder',
        folderOpen: 'Folder',
      },
      apply: true,
    });

    const settings = await service.getAppearanceSettings();

    const icons = await service.resolveIcons({
      icons: [
        { space: 'code', kind: 'file', name: 'index.ts', extension: 'ts' },
        { space: 'cowork', kind: 'folder', name: 'src', path: '/workspace/src' },
        { space: 'code', kind: 'file', name: 'image.png', extension: 'png' },
      ],
    });

    expect(settings.iconThemeBySpace).toEqual({ default: iconTheme.id, code: iconTheme.id, cowork: iconTheme.id });
    expect(icons[0]).toEqual({ type: 'svg', src: svgDataUri, label: 'file' });
    expect(icons[1]).toEqual({ type: 'svg', src: svgDataUri, label: 'folder' });
    expect(icons[2]).toEqual({ type: 'image', src: pngDataUri, label: 'png' });
  });

  test('falls back to built-in color theme when saved color theme is missing', async () => {
    const service = createAppearanceService({
      getOrCreatePreferences: async () =>
        ({
          id: 'settings',
          activeThemeId: null,
          activeIconThemeId: null,
          colorThemeId: 'missing-color',
          defaultIconThemeId: BUILTIN_ICON_THEME_ID,
          codeIconThemeId: null,
          coworkIconThemeId: null,
          productIconThemeId: null,
          workspaceNavPlacement: 'left',
          codeActivityPlacement: 'left',
          codeChatPlacement: 'right',
          codePanelPlacement: 'bottom',
        }) as never,
    });

    const resolved = await service.getEffectiveColorTheme();

    expect(resolved.id).toBe(BUILTIN_COLOR_THEME_ID);
    expect(resolved.tokens['--lk-bg']).toBe('oklch(0.17 0.008 300)');
  });

  test('resetAppearanceSettings restores built-in ids and clears space overrides', async () => {
    const service = createAppearanceService();

    await service.updateAppearanceSettings({
      colorThemeId: 'custom-color',
      iconThemeBySpace: {
        default: 'custom-default',
        code: 'custom-code',
        cowork: 'custom-cowork',
      },
      productIconThemeId: 'custom-product',
    });

    const settings = await service.resetAppearanceSettings();

    expect(settings).toEqual({
      colorThemeId: BUILTIN_COLOR_THEME_ID,
      iconThemeBySpace: {
        default: BUILTIN_ICON_THEME_ID,
      },
    });
  });

  test('installs local catalog marketplace appearance extension through catalog port', async () => {
    const marketplaceExtension: MarketplaceAppearanceExtension = {
      id: 'lilka.catalog-crisp-appearance',
      name: 'catalog-crisp-appearance',
      displayName: 'Crisp Appearance Pack',
      publisher: 'lilka',
      source: 'local-catalog',
      categories: ['icon-theme', 'color-theme'],
      compatible: true,
      installed: false,
      installable: true,
    };
    const installedExtension = {
      id: marketplaceExtension.id,
      publisher: 'lilka',
      name: 'catalog-crisp-appearance',
      version: '1.0.0',
      displayName: 'Crisp Appearance Pack',
      source: 'local-catalog' as const,
      iconThemes: [
        {
          id: 'lilka.catalog-icons',
          label: 'Catalog Icons',
          sourceExtensionId: marketplaceExtension.id,
          capabilities: {},
        },
      ],
      colorThemes: [
        {
          id: 'lilka.catalog-color',
          label: 'Catalog Color',
          sourceExtensionId: marketplaceExtension.id,
          uiTheme: 'vs-dark' as const,
        },
      ],
      productIconThemes: [],
      enabled: true,
    };
    const service = createAppearanceService(
      {},
      {
        listAppearanceExtensions: async () => [marketplaceExtension],
        findInstallCandidate: async () => ({ extension: marketplaceExtension, installedExtension, warnings: ['local catalog'] }),
      },
    );

    const result = await service.installMarketplaceAppearanceExtension({ id: marketplaceExtension.id });
    const extensions = await service.listMarketplaceAppearanceExtensions();

    expect(result.extension.id).toBe(marketplaceExtension.id);
    expect(result.warnings).toEqual(['local catalog']);
    expect(extensions.find((extension) => extension.id === marketplaceExtension.id)?.installed).toBe(true);
    expect(extensions.find((extension) => extension.id === marketplaceExtension.id)?.installable).toBe(false);
  });

  test('filters marketplace appearance extensions by installed, compatible and category', async () => {
    const installedExtension = {
      id: 'installed.icons',
      publisher: 'lilka',
      name: 'installed-icons',
      version: '1.0.0',
      displayName: 'Installed Icons',
      source: 'local-catalog' as const,
      iconThemes: [{ id: 'installed.icons.theme', label: 'Installed Icons', sourceExtensionId: 'installed.icons', capabilities: {} }],
      colorThemes: [],
      productIconThemes: [],
      enabled: true,
    };
    const extensions: MarketplaceAppearanceExtension[] = [
      {
        id: installedExtension.id,
        name: 'installed-icons',
        displayName: 'Installed Icons',
        source: 'local-catalog',
        categories: ['icon-theme'],
        compatible: true,
        installed: false,
        installable: true,
      },
      {
        id: 'future.color',
        name: 'future-color',
        displayName: 'Future Color',
        source: 'lilka-marketplace',
        categories: ['color-theme'],
        compatible: false,
        installed: false,
        installable: false,
      },
    ];
    const service = createAppearanceService(
      {
        listInstalledExtensions: async () => [installedExtension] as never,
      },
      {
        listAppearanceExtensions: async () => extensions,
      },
    );

    expect((await service.listMarketplaceAppearanceExtensions({ filter: 'installed' })).map((extension) => extension.id)).toEqual(['installed.icons']);
    expect((await service.listMarketplaceAppearanceExtensions({ filter: 'compatible' })).map((extension) => extension.id)).toEqual(['installed.icons']);
    expect((await service.listMarketplaceAppearanceExtensions({ filter: 'color-theme' })).map((extension) => extension.id)).toEqual(['future.color']);
  });

  test('rejects remote marketplace appearance extension install until adapter exists', async () => {
    const service = createAppearanceService(
      {},
      {
        listAppearanceExtensions: async () => [],
        findInstallCandidate: async () => ({
          extension: {
            id: 'open-vsx.future-icons',
            name: 'future-icons',
            displayName: 'Future Icons',
            source: 'open-vsx',
            categories: ['icon-theme'],
            compatible: true,
            installed: false,
            installable: false,
            installUnavailableReason: 'Coming soon',
          } satisfies MarketplaceAppearanceExtension,
        }),
      },
    );

    await expect(service.installMarketplaceAppearanceExtension({ id: 'open-vsx.future-icons' })).rejects.toThrow('Coming soon');
  });
});
