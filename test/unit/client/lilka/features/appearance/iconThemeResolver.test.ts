import { describe, expect, it } from 'bun:test';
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
});
