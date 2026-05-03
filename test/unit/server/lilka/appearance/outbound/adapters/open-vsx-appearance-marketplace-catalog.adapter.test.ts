import { afterEach, describe, expect, mock, test } from 'bun:test';
import type { AppearanceExtensionPackageInstallerContract } from '@/server/lilka/appearance/domain/contracts/appearance-extension-package-installer.contract';
import { OpenVsxAppearanceMarketplaceCatalogAdapter } from '@/server/lilka/appearance/outbound/adapters/open-vsx-appearance-marketplace-catalog.adapter';
import type { EnvAdapter } from '@/server/shared/infrastructure/env/env.adapter';
import type { InstalledAppearanceExtension } from '@/server/shared/schemas/appearance-schemas';
import { createPinoLoggerMock } from '../../../../../../utils/logger.mock';

const originalFetch = globalThis.fetch;

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    headers: { 'content-type': 'application/json' },
  });
}

function installFetchMock(handler: (url: string) => unknown | Response): ReturnType<typeof mock> {
  const fetchMock = mock(async (input: RequestInfo | URL) => {
    const url = input instanceof Request ? input.url : String(input);
    const response = handler(url);
    return response instanceof Response ? response : jsonResponse(response);
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  return fetchMock;
}

function createAdapter(installer: AppearanceExtensionPackageInstallerContract) {
  return new OpenVsxAppearanceMarketplaceCatalogAdapter(
    { openVsxBaseUrl: 'https://open-vsx.test/api' } as EnvAdapter,
    installer,
    createPinoLoggerMock() as never,
  );
}

function createInstalledExtension(): InstalledAppearanceExtension {
  return {
    id: 'miguelsolorio.symbols',
    publisher: 'miguelsolorio',
    name: 'symbols',
    version: '0.0.1',
    displayName: 'Symbols',
    source: 'vsix',
    iconThemes: [
      {
        id: 'miguelsolorio.symbols.symbol-icons',
        label: 'Symbol Icons',
        path: './src/symbol-icon-theme.modified.json',
        sourceExtensionId: 'miguelsolorio.symbols',
        capabilities: { fileIcons: true, folderIcons: true, svg: true },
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
    installedPath: '/tmp/symbols',
    enabled: true,
  };
}

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('OpenVsxAppearanceMarketplaceCatalogAdapter', () => {
  test('classifies search results by package contributes when categories are null', async () => {
    const installer = { installLocalPackage: async () => ({ extension: createInstalledExtension(), warnings: [] }) };
    const fetchMock = installFetchMock((url) => {
      if (url.includes('/-/search')) {
        expect(url).toContain('query=dracula');
        return {
          extensions: [
            {
              namespace: 'dracula-theme',
              name: 'theme-dracula',
              displayName: 'Dracula Theme Official',
              version: '2.25.1',
              categories: null,
              files: { manifest: 'https://cdn.test/dracula/package.json', download: 'https://cdn.test/dracula.vsix' },
              downloadCount: 123456,
              timestamp: '2026-01-01T00:00:00Z',
            },
          ],
          totalSize: 1,
        };
      }

      if (url === 'https://open-vsx.test/api/dracula-theme/theme-dracula') {
        return {
          namespace: 'dracula-theme',
          name: 'theme-dracula',
          displayName: 'Dracula Theme Official',
          description: 'Official Dracula theme',
          version: '2.25.1',
          categories: null,
          files: {
            manifest: 'https://cdn.test/dracula/package.json',
            download: 'https://cdn.test/dracula.vsix',
          },
          downloadCount: 123456,
          timestamp: '2026-01-01T00:00:00Z',
        };
      }

      if (url === 'https://cdn.test/dracula/package.json' || url === 'https://open-vsx.test/api/dracula-theme/theme-dracula/2.25.1/file/package.json') {
        return {
          publisher: 'dracula-theme',
          name: 'theme-dracula',
          displayName: 'Dracula Theme Official',
          version: '2.25.1',
          contributes: {
            themes: [{ label: 'Dracula Theme', uiTheme: 'vs-dark', path: './theme/dracula.json' }],
          },
        };
      }

      return new Response('Not found', { status: 404 });
    });

    const extensions = await createAdapter(installer as never).listAppearanceExtensions({ query: 'dracula', source: 'open-vsx', limit: 5 });

    expect(fetchMock).toHaveBeenCalled();
    expect(extensions).toHaveLength(1);
    expect(extensions[0]).toMatchObject({
      id: 'open-vsx.dracula-theme.theme-dracula',
      displayName: 'Dracula Theme Official',
      source: 'open-vsx',
      categories: ['color-theme'],
      downloadCount: 123456,
      publishedAt: '2026-01-01T00:00:00Z',
      installable: true,
    });
  });

  test('installs remote visual extension and rewrites installed ids to Open VSX coordinates', async () => {
    const installInputs: unknown[] = [];
    const installer: AppearanceExtensionPackageInstallerContract = {
      installLocalPackage: async (input) => {
        installInputs.push(input);
        return { extension: createInstalledExtension(), warnings: ['symbols installed'] };
      },
    };
    installFetchMock((url) => {
      if (url.includes('/-/search')) {
        return {
          extensions: [
            {
              namespace: 'miguelsolorio',
              name: 'symbols',
              displayName: 'Symbols',
              version: '0.0.1',
              categories: null,
              files: { manifest: 'https://cdn.test/symbols/package.json', download: 'https://cdn.test/symbols.vsix' },
              downloadCount: 98765,
            },
          ],
          totalSize: 1,
        };
      }

      if (url === 'https://open-vsx.test/api/miguelsolorio/symbols') {
        return {
          namespace: 'miguelsolorio',
          name: 'symbols',
          displayName: 'Symbols',
          description: 'File and folder icon theme',
          version: '0.0.1',
          files: {
            manifest: 'https://cdn.test/symbols/package.json',
            download: 'https://cdn.test/symbols.vsix',
          },
          downloadCount: 98765,
        };
      }

      if (url === 'https://openvsx.eclipsecontent.org/miguelsolorio/symbols/0.0.25/package.json' || url === 'https://cdn.test/symbols/package.json') {
        return {
          publisher: 'miguelsolorio',
          name: 'symbols',
          displayName: 'Symbols',
          version: '0.0.25',
          contributes: {
            iconThemes: [{ id: 'symbols', label: 'Symbol Icons', path: './src/symbol-icon-theme.modified.json' }],
            configuration: {
              type: 'object',
              title: 'Symbols',
              properties: {},
            },
          },
        };
      }

      return new Response('Not found', { status: 404 });
    });

    const candidate = await createAdapter(installer).findInstallCandidate('open-vsx.miguelsolorio.symbols');

    expect(installInputs).toEqual([
      {
        sourcePath: 'https://openvsx.eclipsecontent.org/miguelsolorio/symbols/0.0.25/miguelsolorio.symbols-0.0.25.vsix',
        source: 'remote',
      },
    ]);
    expect(candidate?.warnings).toEqual(['symbols installed']);
    expect(candidate?.extension).toMatchObject({
      id: 'open-vsx.miguelsolorio.symbols',
      categories: ['icon-theme'],
      installable: true,
    });
    expect(candidate?.installedExtension).toMatchObject({
      id: 'open-vsx.miguelsolorio.symbols',
      source: 'open-vsx',
      publisher: 'miguelsolorio',
      name: 'symbols',
    });
    expect(candidate?.installedExtension?.iconThemes[0]?.sourceExtensionId).toBe('open-vsx.miguelsolorio.symbols');
  });

  test('keeps known visual extensions in text search results', async () => {
    const installer = { installLocalPackage: async () => ({ extension: createInstalledExtension(), warnings: [] }) };
    installFetchMock((url) => {
      if (url.includes('/-/search')) {
        return {
          extensions: [
            {
              namespace: 'castrogusttavo',
              name: 'symbols',
              displayName: 'Symbols',
              version: '0.0.18',
              categories: null,
              files: { manifest: 'https://cdn.test/castro-symbols/package.json', download: 'https://cdn.test/castro-symbols.vsix' },
            },
          ],
          totalSize: 1,
        };
      }

      if (url === 'https://openvsx.eclipsecontent.org/miguelsolorio/symbols/0.0.25/package.json') {
        return {
          publisher: 'miguelsolorio',
          name: 'symbols',
          displayName: 'Symbols',
          version: '0.0.25',
          contributes: {
            iconThemes: [{ id: 'symbols', label: 'Symbol Icons', path: './src/symbol-icon-theme.modified.json' }],
          },
        };
      }

      if (url === 'https://cdn.test/castro-symbols/package.json') {
        return {
          publisher: 'castrogusttavo',
          name: 'symbols',
          displayName: 'Symbols',
          version: '0.0.18',
          contributes: {
            iconThemes: [{ id: 'symbols', label: 'Symbols', path: './icons/symbols.json' }],
          },
        };
      }

      return new Response('Not found', { status: 404 });
    });

    const extensions = await createAdapter(installer as never).listAppearanceExtensions({ query: 'symbols', source: 'open-vsx', limit: 5 });

    expect(extensions.map((extension) => extension.id)).toEqual(['open-vsx.miguelsolorio.symbols', 'open-vsx.castrogusttavo.symbols']);
  });

  test('falls back to known visual extensions when Open VSX search is unavailable', async () => {
    const installer = { installLocalPackage: async () => ({ extension: createInstalledExtension(), warnings: [] }) };
    installFetchMock((url) => {
      if (url.includes('/-/search')) return new Response('Bad gateway', { status: 502 });
      if (url === 'https://openvsx.eclipsecontent.org/dracula-theme/theme-dracula/2.25.1/package.json') {
        return {
          publisher: 'dracula-theme',
          name: 'theme-dracula',
          displayName: 'Dracula Theme Official',
          version: '2.25.1',
          contributes: {
            themes: [{ label: 'Dracula Theme', uiTheme: 'vs-dark', path: './theme/dracula.json' }],
          },
        };
      }

      return new Response('Not found', { status: 404 });
    });

    const extensions = await createAdapter(installer as never).listAppearanceExtensions({ query: 'dracula', source: 'open-vsx', limit: 5 });

    expect(extensions).toHaveLength(1);
    expect(extensions[0]).toMatchObject({
      id: 'open-vsx.dracula-theme.theme-dracula',
      categories: ['color-theme'],
      installable: true,
      version: '2.25.1',
    });
  });
});
