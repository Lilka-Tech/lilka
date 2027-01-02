import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import JSZip from 'jszip';
import { LoggerModule } from 'nestjs-pino';
import { ResolveAppearanceIconsUseCase } from '@/server/lilka/icons/domain/use-cases/resolve-appearance-icons.use-case';
import { OpenVsxAppearanceService } from '@/server/lilka/marketplace-catalog/application/openvsx-appearance.service';
import { MarketplaceCatalogModule } from '@/server/lilka/marketplace-catalog/marketplace-catalog.module';
import { ProvidersSeed } from '@/server/lilka/providers/outbound/seed/provider.seed';
import { QueryActiveAppearanceThemeUseCase } from '@/server/lilka/themes/domain/use-cases/query-active-appearance-theme.use-case';
import { GlobalModule } from '@/server/shared/modules/global.module';
import { lilkaSqliteTypeOrmRoot } from '../../../../shared/lilka-sqlite-test-db';

const oldOpenVsxUrl = process.env.OPEN_VSX_BASE_URL;
let server: ReturnType<typeof Bun.serve>;
let app: any;
let openVsxService: OpenVsxAppearanceService;
let queryActiveTheme: QueryActiveAppearanceThemeUseCase;
let resolveIcons: ResolveAppearanceIconsUseCase;
let failRequests = false;

async function buildThemeVsix(): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file(
    'extension/package.json',
    JSON.stringify({
      name: 'tokyo-night',
      displayName: 'Tokyo Night',
      description: 'Downtown Tokyo lights color theme',
      contributes: {
        themes: [{ label: 'Tokyo Night', uiTheme: 'vs-dark', path: './themes/tokyo-night.json' }],
      },
    }),
  );
  zip.file(
    'extension/themes/base.json',
    JSON.stringify({
      type: 'dark',
      colors: {
        'sideBar.background': '#16161e',
        'panel.border': '#101014',
      },
      tokenColors: [{ scope: 'comment', settings: { foreground: '#565f89' } }],
    }),
  );
  zip.file(
    'extension/themes/tokyo-night.json',
    `{
      // JSONC comment in VS Code theme
      "name": "Tokyo Night",
      "include": "./base.json",
      "colors": {
        "editor.background": "#1a1b26",
        "editor.foreground": "#c0caf5",
        "focusBorder": "#7aa2f7",
      },
    }`,
  );
  return zip.generateAsync({ type: 'uint8array' });
}

async function buildIconVsix(): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file(
    'extension/package.json',
    JSON.stringify({
      name: 'tokyo-icons',
      displayName: 'Tokyo Icons',
      description: 'Minimal file icon theme',
      contributes: {
        iconThemes: [{ id: 'tokyo-icons', label: 'Tokyo Icons', path: './icons/manifest.json' }],
      },
    }),
  );
  zip.file(
    'extension/icons/manifest.json',
    `{
      // Icon theme manifest
      "iconDefinitions": {
        "ts_file": { "iconPath": "./svg/ts.svg" },
        "src_dir": { "iconPath": "./svg/src.svg" },
        "src_dir_open": { "iconPath": "./svg/src-open.svg" },
        "generic_file": { "iconPath": "./svg/file.svg" }
      },
      "fileExtensions": { "ts": "ts_file" },
      "folderNames": { "src": "src_dir" },
      "folderNamesExpanded": { "src": "src_dir_open" },
      "file": "generic_file"
    }`,
  );
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" fill="#7aa2f7"/></svg>';
  zip.file('extension/icons/svg/ts.svg', svg);
  zip.file('extension/icons/svg/src.svg', svg);
  zip.file('extension/icons/svg/src-open.svg', svg);
  zip.file('extension/icons/svg/file.svg', svg);
  return zip.generateAsync({ type: 'uint8array' });
}

beforeAll(async () => {
  const themeVsix = await buildThemeVsix();
  const iconVsix = await buildIconVsix();

  server = Bun.serve({
    port: 0,
    fetch(request) {
      if (failRequests) {
        return new Response('Service Unavailable', { status: 503 });
      }
      const url = new URL(request.url);
      const origin = url.origin;

      if (url.pathname === '/api/-/search') {
        const query = (url.searchParams.get('query') ?? '').toLowerCase();
        const extensions = [];
        if (query.includes('tokyo') && !query.includes('icon')) {
          extensions.push({
            namespace: 'enkia',
            name: 'tokyo-night',
            displayName: 'Tokyo Night',
            description: 'A clean Visual Studio Code theme celebrating Tokyo at night.',
            version: '1.1.2',
            downloadCount: 190157,
            timestamp: '2026-02-06T03:16:56Z',
            files: { download: `${origin}/vsix/tokyo-night.vsix`, icon: `${origin}/icon.png` },
          });
        }
        if (query.includes('tokyo') || query.includes('icon')) {
          extensions.push({
            namespace: 'enkia',
            name: 'tokyo-icons',
            displayName: 'Tokyo Icons',
            description: 'File icon theme for Visual Studio Code',
            version: '2.0.0',
            downloadCount: 42100,
            timestamp: '2026-03-01T00:00:00Z',
            files: { download: `${origin}/vsix/tokyo-icons.vsix` },
          });
        }
        return Response.json({ extensions });
      }

      if (url.pathname === '/api/enkia/tokyo-night/1.1.2' || url.pathname === '/api/enkia/tokyo-night/latest') {
        return Response.json({
          namespace: 'enkia',
          name: 'tokyo-night',
          displayName: 'Tokyo Night',
          description: 'A clean Visual Studio Code theme celebrating Tokyo at night.',
          version: '1.1.2',
          files: { download: `${origin}/vsix/tokyo-night.vsix` },
        });
      }

      if (url.pathname === '/api/enkia/tokyo-icons/2.0.0' || url.pathname === '/api/enkia/tokyo-icons/latest') {
        return Response.json({
          namespace: 'enkia',
          name: 'tokyo-icons',
          displayName: 'Tokyo Icons',
          description: 'File icon theme for Visual Studio Code',
          version: '2.0.0',
          files: { download: `${origin}/vsix/tokyo-icons.vsix` },
        });
      }

      if (url.pathname === '/vsix/tokyo-night.vsix') {
        return new Response(themeVsix, { headers: { 'content-type': 'application/octet-stream' } });
      }
      if (url.pathname === '/vsix/tokyo-icons.vsix') {
        return new Response(iconVsix, { headers: { 'content-type': 'application/octet-stream' } });
      }
      return new Response('Not Found', { status: 404 });
    },
  });

  process.env.OPEN_VSX_BASE_URL = `http://127.0.0.1:${server.port}/api`;

  const moduleRef = await Test.createTestingModule({
    imports: [TypeOrmModule.forRoot(lilkaSqliteTypeOrmRoot()), GlobalModule, LoggerModule.forRoot(), MarketplaceCatalogModule],
  })
    .overrideProvider(ProvidersSeed)
    .useValue({})
    .compile();

  app = moduleRef.createNestApplication(new FastifyAdapter());
  await app.init();
  openVsxService = app.get(OpenVsxAppearanceService);
  queryActiveTheme = app.get(QueryActiveAppearanceThemeUseCase);
  resolveIcons = app.get(ResolveAppearanceIconsUseCase);
});

afterAll(async () => {
  try {
    await app?.close();
  } finally {
    server?.stop(true);
    if (oldOpenVsxUrl === undefined) delete process.env.OPEN_VSX_BASE_URL;
    else process.env.OPEN_VSX_BASE_URL = oldOpenVsxUrl;
  }
});

describe('Open VSX live search and VSIX installation integration', () => {
  it('searches Open VSX for color themes and icon themes not present in Lilka catalog', async () => {
    const result = await openVsxService.search({ query: 'tokyo', limit: 20 });
    expect(result.degraded).toBe(false);
    expect(result.items.map((item) => ({ id: item.id, type: item.type }))).toEqual([
      { id: 'open-vsx.enkia.tokyo-night', type: 'theme' },
      { id: 'open-vsx.enkia.tokyo-icons', type: 'iconTheme' },
    ]);

    const iconsOnly = await openVsxService.search({ query: 'tokyo', types: ['iconTheme'], limit: 10 });
    expect(iconsOnly.items.map((item) => item.id)).toEqual(['open-vsx.enkia.tokyo-icons']);
  });

  it('previews and installs a JSONC VS Code theme with relative include and activates it locally', async () => {
    const preview = await openVsxService.previewTheme({ id: 'open-vsx.enkia.tokyo-night', version: '1.1.2' });
    expect(preview.tokens['--lk-bg']).toBe('#1a1b26');
    expect(preview.tokens['--lk-bg-2']).toBe('#16161e');
    expect(preview.tokens['--lk-accent']).toBe('#7aa2f7');

    const installed = await openVsxService.install({
      id: 'open-vsx.enkia.tokyo-night',
      type: 'theme',
      version: '1.1.2',
      activate: true,
    });
    expect(installed).toMatchObject({
      marketplaceId: 'open-vsx.enkia.tokyo-night',
      type: 'theme',
      name: 'Tokyo Night',
      version: '1.1.2',
    });

    const active = await queryActiveTheme.execute();
    expect(active.marketplaceId).toBe('open-vsx.enkia.tokyo-night');
    expect(active.tokens['--lk-bg']).toBe('#1a1b26');
    expect(active.tokens['--lk-border']).toBe('#101014');
  });

  it('installs a VS Code icon theme from VSIX and resolves file and expanded folder icons', async () => {
    const installed = await openVsxService.install({
      id: 'open-vsx.enkia.tokyo-icons',
      type: 'iconTheme',
      version: '2.0.0',
      activate: true,
    });
    expect(installed).toMatchObject({
      marketplaceId: 'open-vsx.enkia.tokyo-icons',
      type: 'iconTheme',
      name: 'Tokyo Icons',
      version: '2.0.0',
    });

    const resolved = await resolveIcons.execute({
      icons: [
        { kind: 'file', name: 'index.ts', extension: 'ts' },
        { kind: 'folder', name: 'src', expanded: true },
      ],
    });
    expect(resolved[0]).toMatchObject({ type: 'image', label: 'ts_file' });
    expect(resolved[1]).toMatchObject({ type: 'image', label: 'src_dir_open' });
  });

  it('degrades gracefully without throwing when Open VSX is unreachable', async () => {
    failRequests = true;
    try {
      const result = await openVsxService.search({ query: 'gruvbox', limit: 10 });
      expect(result).toEqual({ items: [], degraded: true });
    } finally {
      failRequests = false;
    }
  });
});
