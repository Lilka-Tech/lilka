import { afterEach, describe, expect, test } from 'bun:test';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { AppearanceExtensionFilesystemAdapter } from '@/server/lilka/appearance/outbound/adapters/appearance-extension-filesystem.adapter';
import { AppearanceExtensionPackageMapper } from '@/server/lilka/appearance/outbound/mappers/appearance-extension-package.mapper';

const createdRoots: string[] = [];

async function createPackage(files: Record<string, string>): Promise<string> {
  const root = path.join(tmpdir(), `lilka-appearance-test-${crypto.randomUUID()}`);
  createdRoots.push(root);
  for (const [relativePath, content] of Object.entries(files)) {
    const target = path.join(root, relativePath);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content);
  }
  return root;
}

function createAdapter() {
  return new AppearanceExtensionFilesystemAdapter({ info: () => undefined } as never, new AppearanceExtensionPackageMapper());
}

afterEach(async () => {
  await Promise.all(createdRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe('AppearanceExtensionFilesystemAdapter', () => {
  test('imports a local visual extension package', async () => {
    const root = await createPackage({
      'package.json': JSON.stringify({
        publisher: 'acme',
        name: 'visual-pack',
        version: '1.0.0',
        displayName: 'Visual Pack',
        contributes: {
          themes: [{ id: 'dark', label: 'Acme Dark', uiTheme: 'vs-dark', path: 'themes/dark.json' }],
          iconThemes: [{ id: 'icons', label: 'Acme Icons', path: 'icons/icons.json' }],
          productIconThemes: [{ id: 'product', label: 'Acme Product', path: 'product/icons.json' }],
        },
      }),
      'themes/dark.json': JSON.stringify({ type: 'dark', colors: { 'editor.background': '#111111' }, tokenColors: [] }),
      'icons/icons.json': JSON.stringify({
        iconDefinitions: { file: { iconPath: './file.svg' } },
        file: 'file',
      }),
      'icons/file.svg': '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
      'product/icons.json': JSON.stringify({ iconDefinitions: {} }),
    });

    const result = await createAdapter().installLocalPackage({ sourcePath: root });

    expect(result.extension.id).toBe('acme.visual-pack');
    expect(result.extension.colorThemes.map((theme) => theme.id)).toContain('acme.visual-pack.dark');
    expect(result.extension.iconThemes[0]?.definition?.iconDefinitions.file?.iconPath).toBe('./file.svg');
    expect(result.extension.productIconThemes?.map((theme) => theme.id)).toContain('acme.visual-pack.product');
    expect(result.warnings).toEqual([]);
  });

  test('accepts non-visual contributes configuration with a visual icon theme', async () => {
    const root = await createPackage({
      'package.json': JSON.stringify({
        publisher: 'miguelsolorio',
        name: 'symbols',
        version: '0.0.1',
        displayName: 'Symbols',
        contributes: {
          iconThemes: [{ id: 'symbols', label: 'Symbol Icons', path: 'src/symbol-icon-theme.modified.json' }],
          configuration: {
            type: 'object',
            title: 'Symbols',
            properties: {
              'symbols.hidesExplorerArrows': {
                type: 'boolean',
                default: false,
              },
            },
          },
        },
      }),
      'src/symbol-icon-theme.modified.json': JSON.stringify({
        iconDefinitions: { folder: { iconPath: './folder.svg' } },
        folder: 'folder',
      }),
      'src/folder.svg': '<svg xmlns="http://www.w3.org/2000/svg"><path d="M1 1h10v10H1z"/></svg>',
    });

    const result = await createAdapter().installLocalPackage({ sourcePath: root });

    expect(result.extension.id).toBe('miguelsolorio.symbols');
    expect(result.extension.iconThemes[0]?.id).toBe('miguelsolorio.symbols.symbols');
    expect(result.extension.iconThemes[0]?.label).toBe('Symbol Icons');
    expect(result.warnings).toEqual([]);
  });

  test('accepts inert package scripts when no extension runtime entrypoint is present', async () => {
    const root = await createPackage({
      'package.json': JSON.stringify({
        publisher: 'dracula-theme',
        name: 'theme-dracula',
        version: '2.25.1',
        displayName: 'Dracula Theme Official',
        scripts: {
          build: 'node ./scripts/build.js',
        },
        contributes: {
          themes: [{ label: 'Dracula Theme', uiTheme: 'vs-dark', path: 'theme/dracula.json' }],
        },
      }),
      'theme/dracula.json': JSON.stringify({ type: 'dark', colors: { 'editor.background': '#282a36' }, tokenColors: [] }),
    });

    const result = await createAdapter().installLocalPackage({ sourcePath: root });

    expect(result.extension.id).toBe('dracula-theme.theme-dracula');
    expect(result.extension.colorThemes[0]?.label).toBe('Dracula Theme');
    expect(result.warnings).toEqual([]);
  });

  test('accepts inert extension entrypoint metadata and persists a sanitized manifest', async () => {
    const root = await createPackage({
      'package.json': JSON.stringify({
        name: 'symbols',
        publisher: 'miguelsolorio',
        version: '0.0.25',
        main: './src/extension.js',
        activationEvents: ['onStartupFinished'],
        contributes: { iconThemes: [{ id: 'symbols', label: 'Symbol Icons', path: 'icons/icons.json' }] },
      }),
      'icons/icons.json': JSON.stringify({
        iconDefinitions: { folder: { iconPath: './folder.svg' } },
        folder: 'folder',
      }),
      'icons/folder.svg': '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
      'src/extension.js': 'module.exports = {};',
    });

    const result = await createAdapter().installLocalPackage({ sourcePath: root });
    const installedManifest = JSON.parse(await readFile(path.join(result.extension.installedPath ?? '', 'package.json'), 'utf8'));

    expect(result.extension.id).toBe('miguelsolorio.symbols');
    expect(installedManifest.main).toBeUndefined();
    expect(installedManifest.activationEvents).toBeUndefined();
    await expect(readFile(path.join(result.extension.installedPath ?? '', 'src/extension.js'), 'utf8')).rejects.toThrow();
  });

  test('accepts SVG assets with embedded raster data images', async () => {
    const root = await createPackage({
      'package.json': JSON.stringify({
        name: 'embedded-raster-icons',
        contributes: { iconThemes: [{ id: 'icons', label: 'Icons', path: 'icons/icons.json' }] },
      }),
      'icons/icons.json': JSON.stringify({
        iconDefinitions: { folder: { iconPath: './folder.svg' } },
        folder: 'folder',
      }),
      'icons/folder.svg':
        '<svg xmlns="http://www.w3.org/2000/svg"><defs><pattern patternContentUnits="objectBoundingBox"><image id="image0" width="1" height="1" href="data:image/png;base64,onabc="/></pattern></defs><use href="#image0"/></svg>',
    });

    const result = await createAdapter().installLocalPackage({ sourcePath: root });

    expect(result.extension.iconThemes[0]?.definition?.iconDefinitions.folder?.iconPath).toBe('./folder.svg');
  });

  test('rejects SVG assets with embedded SVG data images', async () => {
    const root = await createPackage({
      'package.json': JSON.stringify({
        name: 'embedded-svg-icons',
        contributes: { iconThemes: [{ id: 'icons', label: 'Icons', path: 'icons/icons.json' }] },
      }),
      'icons/icons.json': JSON.stringify({
        iconDefinitions: { folder: { iconPath: './folder.svg' } },
        folder: 'folder',
      }),
      'icons/folder.svg': '<svg xmlns="http://www.w3.org/2000/svg"><image href="data:image/svg+xml;base64,PHN2Zy8+"/></svg>',
    });

    await expect(createAdapter().installLocalPackage({ sourcePath: root })).rejects.toThrow('VSIX rejected: SVG contains unsafe content: icons/folder.svg');
  });

  test('rejects browser extension runtime entrypoints', async () => {
    const root = await createPackage({
      'package.json': JSON.stringify({
        name: 'unsafe',
        browser: './extension.js',
        contributes: { themes: [{ label: 'Theme', path: 'theme.json' }] },
      }),
      'theme.json': JSON.stringify({ colors: {}, tokenColors: [] }),
    });

    await expect(createAdapter().installLocalPackage({ sourcePath: root })).rejects.toThrow('VSIX rejected: package.json contains browser');
  });

  test('rejects packages without visual contributions', async () => {
    const root = await createPackage({
      'package.json': JSON.stringify({ name: 'empty', contributes: {} }),
    });

    await expect(createAdapter().installLocalPackage({ sourcePath: root })).rejects.toThrow('VSIX rejected: no supported visual contributions found');
  });

  test('rejects missing referenced icon assets', async () => {
    const root = await createPackage({
      'package.json': JSON.stringify({
        name: 'missing-asset',
        contributes: { iconThemes: [{ id: 'icons', label: 'Icons', path: 'icons/icons.json' }] },
      }),
      'icons/icons.json': JSON.stringify({
        iconDefinitions: { file: { iconPath: './missing.svg' } },
        file: 'file',
      }),
    });

    await expect(createAdapter().installLocalPackage({ sourcePath: root })).rejects.toThrow('VSIX rejected: referenced asset is missing: icons/missing.svg');
  });

  test('rejects path traversal in contribution paths', async () => {
    const root = await createPackage({
      'package.json': JSON.stringify({
        name: 'traversal',
        contributes: { themes: [{ label: 'Theme', path: '../outside.json' }] },
      }),
    });

    await expect(createAdapter().installLocalPackage({ sourcePath: root })).rejects.toThrow('VSIX rejected: package path escapes extension: ../outside.json');
  });
});
