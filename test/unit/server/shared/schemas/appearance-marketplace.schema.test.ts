import { describe, expect, test } from 'bun:test';
import { ListingType } from '@/server/shared/enums/marketplace/listing-type.enum';
import {
  APPEARANCE_VSCODE_COLOR_TOKEN_TO_LILKA_TOKEN,
  AppearanceIconThemeArtifactSchema,
  AppearanceSettingsSchema,
  AppearanceSpaceSchema,
  AppearanceThemeArtifactSchema,
  BUILTIN_COLOR_THEME_ID,
  BUILTIN_ICON_THEME_ID,
  InstalledAppearanceExtensionSchema,
  LILKA_DEFAULT_THEME_TOKENS,
  MarketplaceAppearanceExtensionSchema,
} from '@/server/shared/schemas/appearance-schemas';

describe('appearance marketplace schemas', () => {
  test('accepts a valid theme artifact', () => {
    const result = AppearanceThemeArtifactSchema.safeParse({
      manifestVersion: '1.0',
      type: 'theme',
      name: 'VSCode Dark',
      description: 'Dark editor theme',
      semver: '1.0.0',
      modeHint: 'dark',
      tokens: {
        '--lk-bg': 'oklch(0.17 0.008 300)',
        '--lk-panel': 'oklch(0.21 0.009 300)',
        '--lk-fg': 'oklch(0.97 0.005 300)',
      },
    });

    expect(result.success).toBe(true);
  });

  test('maps supported VS Code color tokens to Lilka tokens', () => {
    const result = AppearanceThemeArtifactSchema.parse({
      manifestVersion: '1.0',
      type: 'theme',
      name: 'VSCode Dark',
      description: 'Dark editor theme',
      semver: '1.0.0',
      modeHint: 'dark',
      tokens: {
        'editor.background': '#1e1e1e',
        'editor.foreground': '#d4d4d4',
        'sideBar.background': '#252526',
        'activityBar.background': '#333333',
        'panel.background': '#1e1e1e',
        'button.background': '#0e639c',
        'button.hoverBackground': '#1177bb',
        'input.background': '#3c3c3c',
        'list.activeSelectionBackground': '#094771',
        border: '#454545',
      },
    });

    expect(result.tokens).toEqual({
      '--lk-bg': '#1e1e1e',
      '--lk-fg': '#d4d4d4',
      '--lk-bg-2': '#252526',
      '--lk-bg-3': '#333333',
      '--lk-panel': '#1e1e1e',
      '--lk-accent': '#0e639c',
      '--lk-accent-2': '#1177bb',
      '--lk-accent-soft': '#094771',
      '--lk-border': '#454545',
    });
  });

  test('exposes the initial supported VS Code token mapping and default fallbacks', () => {
    expect(APPEARANCE_VSCODE_COLOR_TOKEN_TO_LILKA_TOKEN['editor.background']).toBe('--lk-bg');
    expect(APPEARANCE_VSCODE_COLOR_TOKEN_TO_LILKA_TOKEN['sideBar.background']).toBe('--lk-bg-2');
    expect(APPEARANCE_VSCODE_COLOR_TOKEN_TO_LILKA_TOKEN['activityBar.background']).toBe('--lk-bg-3');
    expect(APPEARANCE_VSCODE_COLOR_TOKEN_TO_LILKA_TOKEN['panel.background']).toBe('--lk-panel');
    expect(APPEARANCE_VSCODE_COLOR_TOKEN_TO_LILKA_TOKEN['button.background']).toBe('--lk-accent');
    expect(APPEARANCE_VSCODE_COLOR_TOKEN_TO_LILKA_TOKEN['input.background']).toBe('--lk-bg-3');
    expect(APPEARANCE_VSCODE_COLOR_TOKEN_TO_LILKA_TOKEN['list.activeSelectionBackground']).toBe('--lk-accent-soft');
    expect(APPEARANCE_VSCODE_COLOR_TOKEN_TO_LILKA_TOKEN.border).toBe('--lk-border');
    expect(LILKA_DEFAULT_THEME_TOKENS.dark['--lk-bg']).toBe('oklch(0.17 0.008 300)');
    expect(LILKA_DEFAULT_THEME_TOKENS.light['--lk-fg']).toBe('oklch(0.22 0.01 300)');
  });

  test('ignores theme tokens outside the allowlist so Lilka defaults remain effective', () => {
    const result = AppearanceThemeArtifactSchema.safeParse({
      manifestVersion: '1.0',
      type: 'theme',
      name: 'Unsafe',
      description: 'Unsafe theme',
      semver: '1.0.0',
      modeHint: 'dark',
      tokens: {
        '--lk-bg': 'black',
        '--unsafe-token': 'red',
      },
    });

    expect(result.success).toBe(true);
    if (result.success) expect(result.data.tokens).toEqual({ '--lk-bg': 'black' });
  });

  test('rejects icon themes without fallback', () => {
    const result = AppearanceIconThemeArtifactSchema.safeParse({
      manifestVersion: '1.0',
      type: 'iconTheme',
      name: 'Files',
      description: 'File icon theme',
      semver: '1.0.0',
      fileIcons: { '.ts': 'Code' },
      folderIcons: { src: 'Folder' },
    });

    expect(result.success).toBe(false);
  });

  test('accepts all marketplace listing types', () => {
    const types = Object.values(ListingType).map(String);
    expect(types).toEqual(['agency', 'agent', 'skill', 'theme', 'iconTheme', 'plugin']);
  });

  test('defaults appearance settings to built-in color and icon themes', () => {
    const result = AppearanceSettingsSchema.parse({});

    expect(result).toEqual({
      colorThemeId: BUILTIN_COLOR_THEME_ID,
      iconThemeBySpace: {
        default: BUILTIN_ICON_THEME_ID,
      },
    });
  });

  test('accepts independent icon theme overrides by space', () => {
    const result = AppearanceSettingsSchema.safeParse({
      colorThemeId: 'color-theme',
      iconThemeBySpace: {
        default: 'default-icons',
        code: 'code-icons',
        cowork: 'cowork-icons',
      },
      productIconThemeId: 'product-icons',
    });

    expect(result.success).toBe(true);
  });

  test('accepts VS Code style icon theme definitions', () => {
    const result = AppearanceIconThemeArtifactSchema.safeParse({
      manifestVersion: '1.0',
      type: 'iconTheme',
      name: 'VS Code Icons',
      description: 'VS Code compatible icon theme',
      semver: '1.0.0',
      definition: {
        iconDefinitions: {
          file: { iconPath: './file.svg' },
          folder: { iconPath: './folder.svg' },
          ts: { iconPath: './typescript.svg' },
          packageJson: { fontCharacter: '\\ea60', fontId: 'icons' },
        },
        file: 'file',
        folder: 'folder',
        folderExpanded: 'folder',
        fileExtensions: { ts: 'ts' },
        fileNames: { 'package.json': 'packageJson' },
        folderNames: { src: 'folder' },
        folderNamesExpanded: { src: 'folder' },
        languageIds: { typescript: 'ts' },
        hidesExplorerArrows: true,
        fonts: [{ id: 'icons', src: [{ path: './icons.woff', format: 'woff' }] }],
      },
      fallback: { file: 'File', folder: 'Folder', folderOpen: 'Folder' },
    });

    expect(result.success).toBe(true);
  });

  test('rejects unsupported appearance spaces', () => {
    const result = AppearanceSpaceSchema.safeParse('chat');

    expect(result.success).toBe(false);
  });

  test('accepts installed appearance extension manifests', () => {
    const result = InstalledAppearanceExtensionSchema.safeParse({
      id: 'publisher.theme-pack',
      publisher: 'publisher',
      name: 'theme-pack',
      version: '1.0.0',
      displayName: 'Theme Pack',
      source: 'vsix',
      iconThemes: [
        {
          id: 'theme-pack.icons',
          label: 'Theme Pack Icons',
          sourceExtensionId: 'publisher.theme-pack',
          capabilities: { fileIcons: true, folderIcons: true, svg: true },
        },
      ],
      colorThemes: [
        {
          id: 'theme-pack.dark',
          label: 'Theme Pack Dark',
          sourceExtensionId: 'publisher.theme-pack',
          uiTheme: 'vs-dark',
        },
      ],
      enabled: true,
    });

    expect(result.success).toBe(true);
  });

  test('accepts marketplace appearance extension summaries with local and future sources', () => {
    const local = MarketplaceAppearanceExtensionSchema.safeParse({
      id: 'lilka.catalog-crisp-appearance',
      name: 'catalog-crisp-appearance',
      displayName: 'Crisp Appearance Pack',
      publisher: 'lilka',
      source: 'local-catalog',
      categories: ['icon-theme', 'color-theme'],
      compatible: true,
      installed: false,
      installable: true,
    });
    const remote = MarketplaceAppearanceExtensionSchema.safeParse({
      id: 'open-vsx.future-icons',
      name: 'future-icons',
      displayName: 'Future Icons',
      source: 'open-vsx',
      categories: ['icon-theme'],
      compatible: true,
      installed: false,
      installable: false,
      installUnavailableReason: 'Coming soon',
    });

    expect(local.success).toBe(true);
    expect(remote.success).toBe(true);
  });
});
