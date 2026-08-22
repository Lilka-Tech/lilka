import { describe, expect, it } from 'bun:test';
import { ResolveAppearanceIconsUseCase } from '@/server/lilka/appearance-icons/domain/use-cases/resolve-appearance-icons.use-case';

describe('ResolveAppearanceIconsUseCase', () => {
  it('resolves converted marketplace icon definitions and fallbacks', async () => {
    const theme = {
      definition: {
        fileIcons: {
          '.ts': 'typescript',
          'package.json': 'packageJson',
        },
        folderIcons: {
          src: 'folderSrc',
        },
      },
      assets: {
        typescript: 'data:image/svg+xml;base64,PHN2Zy8+',
        packageJson: 'data:image/svg+xml;base64,PHN2Zy8+',
        folderSrc: 'data:image/svg+xml;base64,PHN2Zy8+',
        document: 'data:image/svg+xml;base64,PHN2Zy8+',
      },
      fallback: {
        file: 'document',
        folder: 'folder',
        folderOpen: 'folderOpen',
      },
    };
    const useCase = new ResolveAppearanceIconsUseCase({ execute: async () => theme } as any, { info: () => undefined, debug: () => undefined } as any);

    const result = await useCase.execute({
      icons: [
        { kind: 'file', name: 'index.ts', extension: '.ts', path: 'src/index.ts' },
        { kind: 'file', name: 'package.json', extension: '.json', path: 'package.json' },
        { kind: 'folder', name: 'src', path: 'src' },
        { kind: 'file', name: 'README.md', extension: '.md', path: 'README.md' },
      ],
    });

    expect(result).toEqual([
      { type: 'image', src: theme.assets.typescript, label: 'typescript' },
      { type: 'image', src: theme.assets.packageJson, label: 'packageJson' },
      { type: 'image', src: theme.assets.folderSrc, label: 'folderSrc' },
      { type: 'image', src: theme.assets.document, label: 'document' },
    ]);
  });
});
