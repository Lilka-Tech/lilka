import { afterEach, describe, expect, test } from 'bun:test';
import { mkdir, rm, writeFile } from 'node:fs/promises';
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

  test('rejects extension runtime entrypoints', async () => {
    const root = await createPackage({
      'package.json': JSON.stringify({
        name: 'unsafe',
        main: './extension.js',
        contributes: { themes: [{ label: 'Theme', path: 'theme.json' }] },
      }),
      'theme.json': JSON.stringify({ colors: {}, tokenColors: [] }),
    });

    await expect(createAdapter().installLocalPackage({ sourcePath: root })).rejects.toThrow('VSIX rejected: package.json contains main');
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
