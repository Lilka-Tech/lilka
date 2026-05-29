import { describe, expect, it } from 'bun:test';
import { createAppearanceIconThemeFromEntity } from '@/client/lilka/features/appearance/hooks/useAppearanceIconResolver';
import { type AppearanceIconTheme, DEFAULT_APPEARANCE_ICON_THEME, resolveAppearanceFileIcon } from '@/client/lilka/features/appearance/iconThemeResolver';

const customTheme: AppearanceIconTheme = {
  ...DEFAULT_APPEARANCE_ICON_THEME,
  id: 'custom.icons',
  fileIcons: {
    '.ts': 'Code',
    'package.json': 'Settings',
  },
  folderIcons: {
    src: 'Code',
    '.specs': 'Sparkles',
  },
  fallback: {
    file: 'File',
    folder: 'Folder',
    folderOpen: 'Folder',
  },
};

describe('resolveAppearanceFileIcon', () => {
  it('falls back to built-in file and folder icons without a theme', () => {
    expect(resolveAppearanceFileIcon(null, { name: 'index.ts', isDirectory: false })).toBe('File');
    expect(resolveAppearanceFileIcon(undefined, { name: 'src', isDirectory: true })).toBe('Folder');
  });

  it('resolves exact file, extension, and folder matches from the selected theme', () => {
    expect(resolveAppearanceFileIcon(customTheme, { name: 'package.json', isDirectory: false })).toBe('Settings');
    expect(resolveAppearanceFileIcon(customTheme, { name: 'index.ts', isDirectory: false })).toBe('Code');
    expect(resolveAppearanceFileIcon(customTheme, { name: 'src', isDirectory: true })).toBe('Code');
    expect(resolveAppearanceFileIcon(customTheme, { name: '.specs', isDirectory: true })).toBe('Sparkles');
  });

  it('uses theme fallbacks for unknown targets', () => {
    expect(resolveAppearanceFileIcon(customTheme, { name: 'README', isDirectory: false })).toBe('File');
    expect(resolveAppearanceFileIcon(customTheme, { name: 'docs', isDirectory: true, isExpanded: true })).toBe('Folder');
  });

  it('normalizes VS Code extension mappings for fallback client resolution', () => {
    const theme = createAppearanceIconThemeFromEntity({
      id: 'vscode-icons',
      name: 'VS Code Icons',
      definition: {
        fileExtensions: {
          ts: 'Typescript',
        },
        fileNames: {
          'package.json': 'PackageJson',
        },
      },
      fallback: {},
    });

    expect(resolveAppearanceFileIcon(theme, { name: 'index.ts', isDirectory: false })).toBe('Typescript');
    expect(resolveAppearanceFileIcon(theme, { name: 'package.json', isDirectory: false })).toBe('PackageJson');
  });
});
