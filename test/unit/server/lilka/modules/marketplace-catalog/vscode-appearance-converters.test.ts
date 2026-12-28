import { describe, expect, it } from 'bun:test';
import { VscodeIconConverter } from '@/server/lilka/marketplace-catalog/outbound/mappers/vscode-icon.converter';
import { parseJsonc, VscodeThemeConverter } from '@/server/lilka/marketplace-catalog/outbound/mappers/vscode-theme.converter';

describe('parseJsonc', () => {
  it('strips line comments, block comments, and trailing commas while preserving URLs inside strings', () => {
    const raw = `
    // Leading comment
    {
      "name": "Tokyo Night",
      "homepage": "https://example.com//keep-slashes", /* inline block */
      "colors": {
        "editor.background": "#1a1b26", // trailing line comment
        "editor.foreground": "#c0caf5",
      },
    }
    `;
    const parsed = parseJsonc<{ name: string; homepage: string; colors: Record<string, string> }>(raw);
    expect(parsed).toEqual({
      name: 'Tokyo Night',
      homepage: 'https://example.com//keep-slashes',
      colors: {
        'editor.background': '#1a1b26',
        'editor.foreground': '#c0caf5',
      },
    });
  });
});

describe('VscodeThemeConverter', () => {
  const converter = new VscodeThemeConverter();

  it('converts VS Code dark theme colors into Lilka tokens, background, ui, editor, and preview', () => {
    const result = converter.convert(
      {
        name: 'Tokyo Night',
        type: 'dark',
        colors: {
          'editor.background': '#1a1b26',
          'sideBar.background': '#16161e',
          'editor.foreground': '#c0caf5',
          focusBorder: '#7aa2f7',
          'panel.border': '#101014',
          'terminal.ansiGreen': '#9ece6a',
          'terminal.ansiRed': '#f7768e',
        },
        tokenColors: [{ scope: 'comment', settings: { foreground: '#565f89' } }],
      },
      'vs-dark',
    );

    expect(result.tokens['--lk-bg']).toBe('#1a1b26');
    expect(result.tokens['--lk-bg-2']).toBe('#16161e');
    expect(result.tokens['--lk-fg']).toBe('#c0caf5');
    expect(result.tokens['--lk-accent']).toBe('#7aa2f7');
    expect(result.tokens['--lk-border']).toBe('#101014');
    expect(result.tokens['--lk-ok']).toBe('#9ece6a');
    expect(result.tokens['--lk-err']).toBe('#f7768e');
    expect(result.preview).toEqual({
      background: '#1a1b26',
      foreground: '#c0caf5',
      accent: '#7aa2f7',
      border: '#101014',
    });
    expect(result.background).toMatchObject({ type: 'color', value: '#1a1b26' });
    expect(result.editor).toMatchObject({
      source: 'open-vsx',
      uiTheme: 'vs-dark',
      background: '#1a1b26',
      foreground: '#c0caf5',
    });
  });

  it('expands 3-digit hex colors and provides light fallbacks when uiThemeHint is vs', () => {
    const result = converter.convert({ colors: { 'editor.background': '#fff', 'editor.foreground': '#123' } }, 'vs');
    expect(result.tokens['--lk-bg']).toBe('#ffffff');
    expect(result.tokens['--lk-fg']).toBe('#112233');
    expect(result.tokens['--lk-accent']).toBe('#0969da');
    expect(result.editor.uiTheme).toBe('vs-light');
  });

  it('prefers opaque accent colors over low-alpha focusBorder values', () => {
    const result = converter.convert(
      {
        type: 'dark',
        colors: {
          'editor.background': '#1a1b26',
          'editor.foreground': '#c0caf5',
          focusBorder: '#545c7e33',
          'textLink.foreground': '#7aa2f7',
        },
      },
      'vs-dark',
    );
    expect(result.tokens['--lk-accent']).toBe('#7aa2f7');
  });
});

describe('VscodeIconConverter', () => {
  const converter = new VscodeIconConverter();

  it('maps VS Code file, folder, expanded folder, and language icons into Lilka icon definitions and validated assets', async () => {
    const svgUri = 'data:image/svg+xml;base64,PHN2Zy8+';
    const result = await converter.convert(
      {
        iconDefinitions: {
          ts_icon: { iconPath: './icons/ts.svg' },
          pkg_icon: { iconPath: './icons/pkg.svg' },
          src_folder: { iconPath: './icons/src.svg' },
          src_folder_open: { iconPath: './icons/src-open.svg' },
          default_file: { iconPath: './icons/file.svg' },
          default_folder: { iconPath: './icons/folder.svg' },
          bad_asset: { iconPath: './icons/script.js' },
        },
        fileExtensions: { ts: 'ts_icon', bad: 'bad_asset' },
        fileNames: { 'package.json': 'pkg_icon' },
        folderNames: { src: 'src_folder' },
        folderNamesExpanded: { src: 'src_folder_open' },
        languageIds: { typescript: 'ts_icon' },
        file: 'default_file',
        folder: 'default_folder',
      },
      async (iconPath) => (iconPath.endsWith('.svg') ? svgUri : 'data:text/javascript;base64,YWxlcnQoMSk='),
    );

    expect(result.definition).toMatchObject({
      fileExtensions: { ts: 'ts_icon', bad: 'bad_asset' },
      fileNames: { 'package.json': 'pkg_icon' },
      folderNames: { src: 'src_folder' },
      folderNamesExpanded: { src: 'src_folder_open' },
      languageIds: { typescript: 'ts_icon' },
      file: 'default_file',
      folder: 'default_folder',
      folderExpanded: 'default_folder',
    });
    expect(result.assets.ts_icon).toBe(svgUri);
    expect(result.assets.src_folder_open).toBe(svgUri);
    expect(result.assets.bad_asset).toBeUndefined();
    expect(result.fallback).toEqual({
      file: 'default_file',
      folder: 'default_folder',
      folderOpen: 'default_folder',
    });
  });
});
