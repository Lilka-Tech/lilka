import { describe, expect, test } from 'bun:test';
import { AppearanceIconThemeResolverService } from '@/server/lilka/appearance/domain/services/appearance-icon-theme-resolver.service';
import type { IconThemeManifest, ResolveIconInput } from '@/server/shared/schemas/appearance-schemas';

const baseTheme: IconThemeManifest = {
  id: 'test-icons',
  label: 'Test Icons',
  sourceExtensionId: 'test.extension',
  path: 'extensions/test-icons/icons/theme.json',
  capabilities: { fileIcons: true, folderIcons: true, svg: true, font: true },
  definition: {
    iconDefinitions: {
      file: { iconPath: './file.svg' },
      folder: { iconPath: './folder.svg' },
      folderOpen: { iconPath: './folder-open.svg' },
      typescript: { iconPath: './ts.svg' },
      packageJson: { iconPath: './npm.svg' },
      docker: { iconPath: './docker.svg' },
      clientIndex: { iconPath: './client-index.svg' },
      serverIndex: { iconPath: './server-index.svg' },
      clientComponent: { iconPath: './client-component.svg' },
      src: { iconPath: './src.svg' },
      srcOpen: { iconPath: './src-open.svg' },
      clientComponents: { iconPath: './client-components.svg' },
      serverComponents: { iconPath: './server-components.svg' },
      fontIcon: { fontCharacter: '\\ea60', fontId: 'test-font' },
      inlineSvg: { iconPath: 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciLz4=' },
      inlinePng: { iconPath: 'data:image/png;base64,iVBORw0KGgo=' },
      unsafe: { iconPath: 'https://example.com/icon.svg' },
      empty: {},
    },
    file: 'file',
    folder: 'folder',
    folderExpanded: 'folderOpen',
    fileExtensions: {
      ts: 'typescript',
      json: 'fontIcon',
    },
    fileNames: {
      'package.json': 'packageJson',
      'src/client/components/index.ts': 'clientIndex',
      'src/server/components/index.ts': 'serverIndex',
    },
    folderNames: {
      src: 'src',
      'src/client/components': 'clientComponents',
      'src/server/components': 'serverComponents',
    },
    folderNamesExpanded: {
      src: 'srcOpen',
    },
    languageIds: {
      dockerfile: 'docker',
    },
    fonts: [],
  },
};

function resolve(input: Partial<ResolveIconInput>, theme: IconThemeManifest | null = baseTheme) {
  return new AppearanceIconThemeResolverService().resolve(
    {
      space: 'code',
      kind: 'file',
      name: 'index.ts',
      ...input,
    },
    theme,
  );
}

describe('AppearanceIconThemeResolverService', () => {
  test('resolves file extension matches', () => {
    const result = resolve({ kind: 'file', name: 'index.ts', extension: 'ts' });

    expect(result).toEqual({
      type: 'svg',
      src: 'extensions/test-icons/icons/ts.svg',
      label: 'typescript',
    });
  });

  test('resolves filename before extension', () => {
    const result = resolve({ kind: 'file', name: 'package.json', extension: 'json' });

    expect(result.type).toBe('svg');
    expect(result.label).toBe('packageJson');
    expect(result.src).toEndWith('/npm.svg');
  });

  test('uses the full relative path before basename for same-name files in different folders', () => {
    const client = resolve({ kind: 'file', name: 'index.ts', path: 'src/client/components/index.ts', extension: 'ts' });
    const server = resolve({ kind: 'file', name: 'index.ts', path: 'src/server/components/index.ts', extension: 'ts' });

    expect(client.label).toBe('clientIndex');
    expect(server.label).toBe('serverIndex');
  });

  test('uses the full relative path before folder basename for same-name folders in different branches', () => {
    const client = resolve({ kind: 'folder', name: 'components', path: 'src/client/components', expanded: false });
    const server = resolve({ kind: 'folder', name: 'components', path: 'src/server/components', expanded: false });

    expect(client.label).toBe('clientComponents');
    expect(server.label).toBe('serverComponents');
  });

  test('resolves language ids', () => {
    const result = resolve({ kind: 'file', name: 'Dockerfile', languageId: 'dockerfile' });

    expect(result.type).toBe('svg');
    expect(result.label).toBe('docker');
  });

  test('resolves folder names and expanded folder names', () => {
    const collapsed = resolve({ kind: 'folder', name: 'src', expanded: false });
    const expanded = resolve({ kind: 'folder', name: 'src', expanded: true });

    expect(collapsed.label).toBe('src');
    expect(expanded.label).toBe('srcOpen');
  });

  test('uses default file and folder icons when no specific match exists', () => {
    const file = resolve({ kind: 'file', name: 'unknown.bin' });
    const folder = resolve({ kind: 'folder', name: 'unknown', expanded: false });
    const openFolder = resolve({ kind: 'folder', name: 'unknown', expanded: true });

    expect(file.label).toBe('file');
    expect(folder.label).toBe('folder');
    expect(openFolder.label).toBe('folderOpen');
  });

  test('returns font icons when the selected definition uses a font character', () => {
    const result = resolve({ kind: 'file', name: 'data.json', extension: 'json' });

    expect(result).toEqual({
      type: 'font',
      fontFamily: 'test-font',
      character: '\\ea60',
      label: 'fontIcon',
    });
  });

  test('keeps safe inline SVG data URIs for local custom icon themes', () => {
    const result = resolve(
      { kind: 'file', name: 'custom.inline', extension: 'inline' },
      {
        ...baseTheme,
        definition: {
          ...baseTheme.definition!,
          fileExtensions: { inline: 'inlineSvg' },
        },
      },
    );

    expect(result).toEqual({
      type: 'svg',
      src: 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciLz4=',
      label: 'inlineSvg',
    });
  });

  test('keeps safe inline raster image data URIs for local custom icon themes', () => {
    const result = resolve(
      { kind: 'file', name: 'custom.png', extension: 'png' },
      {
        ...baseTheme,
        definition: {
          ...baseTheme.definition!,
          fileExtensions: { png: 'inlinePng' },
        },
      },
    );

    expect(result).toEqual({
      type: 'image',
      src: 'data:image/png;base64,iVBORw0KGgo=',
      label: 'inlinePng',
    });
  });

  test('falls back when definition or asset path is unsafe', () => {
    const missing = resolve(
      {
        kind: 'file',
        name: 'missing.custom',
        extension: 'custom',
      },
      {
        ...baseTheme,
        definition: {
          ...baseTheme.definition!,
          fileExtensions: { custom: 'missing' },
        },
      },
    );
    const unsafe = resolve(
      {
        kind: 'file',
        name: 'unsafe.svg',
        extension: 'svg',
      },
      {
        ...baseTheme,
        definition: {
          ...baseTheme.definition!,
          fileExtensions: { svg: 'unsafe' },
        },
      },
    );
    const empty = resolve(
      {
        kind: 'file',
        name: 'empty.none',
        extension: 'none',
      },
      {
        ...baseTheme,
        definition: {
          ...baseTheme.definition!,
          fileExtensions: { none: 'empty' },
        },
      },
    );

    expect(missing.type).toBe('fallback');
    expect(unsafe.type).toBe('fallback');
    expect(empty.type).toBe('fallback');
  });

  test('falls back when theme is absent', () => {
    const result = resolve({ kind: 'folder', name: 'src' }, null);

    expect(result).toEqual({ type: 'fallback', label: 'Folder' });
  });
});
