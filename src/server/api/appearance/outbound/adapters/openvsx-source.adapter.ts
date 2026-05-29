import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AppearanceSourceContract, type AppearanceSourceIconResult, type AppearanceSourceThemeResult } from '../../domain/contracts/appearance-source.contract';
import { VscodeIconConverter, type VscodeIconThemeJson } from '../mappers/vscode-icon.converter';
import { VscodeThemeConverter, type VscodeThemeJson } from '../mappers/vscode-theme.converter';

type OpenVsxSearchResult = {
  extensions?: Array<{
    namespace: string;
    name: string;
    displayName?: string;
    description?: string;
    version: string;
    files?: { download?: string; icon?: string };
    categories?: string[];
  }>;
};

type VsixPackageJson = {
  contributes?: {
    themes?: Array<{ label?: string; uiTheme?: string; path?: string }>;
    iconThemes?: Array<{ label?: string; id?: string; path?: string }>;
  };
};

const OPENVSX_API = 'https://open-vsx.org/api';

@Injectable()
export class OpenVsxSourceAdapter extends AppearanceSourceContract {
  constructor(
    @InjectPinoLogger(OpenVsxSourceAdapter.name)
    private readonly logger: PinoLogger,
    private readonly themeConverter: VscodeThemeConverter,
    private readonly iconConverter: VscodeIconConverter,
  ) {
    super();
  }

  async searchThemes(query: string, limit: number): Promise<AppearanceSourceThemeResult[]> {
    if (query.trim().length < 2) return [];
    try {
      const url = `${OPENVSX_API}/-/search?query=${encodeURIComponent(query)}&category=Themes&size=${limit}`;
      const response = await fetch(url);
      if (!response.ok) return [];
      const data = (await response.json()) as OpenVsxSearchResult;
      const results: AppearanceSourceThemeResult[] = [];

      for (const ext of (data.extensions ?? []).slice(0, limit)) {
        const themeJson = await this.fetchThemeJson(ext.namespace, ext.name, ext.version);
        if (!themeJson) continue;
        const { tokens, editor } = this.themeConverter.convert(themeJson);
        if (Object.keys(tokens).length === 0) continue;
        results.push({
          ref: `openvsx:${ext.namespace}.${ext.name}`,
          name: ext.displayName || ext.name,
          description: ext.description || `${ext.namespace}.${ext.name}`,
          tokens,
          editor,
          preview: null,
        });
      }

      this.logger.info(`Found ${results.length} themes for query="${query}"`);
      return results;
    } catch (err) {
      this.logger.warn(`OpenVSX theme search failed: ${err instanceof Error ? err.message : String(err)}`);
      return [];
    }
  }

  async searchIcons(query: string, limit: number): Promise<AppearanceSourceIconResult[]> {
    if (query.trim().length < 2) return [];
    try {
      const url = `${OPENVSX_API}/-/search?query=${encodeURIComponent(query)}&category=Icon%20Themes&size=${limit}`;
      const response = await fetch(url);
      if (!response.ok) return [];
      const data = (await response.json()) as OpenVsxSearchResult;
      const results: AppearanceSourceIconResult[] = [];

      for (const ext of (data.extensions ?? []).slice(0, Math.min(limit, 5))) {
        const iconResult = await this.fetchAndConvertIconTheme(ext.namespace, ext.name, ext.version);
        if (!iconResult) continue;
        results.push({
          ref: `openvsx:${ext.namespace}.${ext.name}`,
          name: ext.displayName || ext.name,
          description: ext.description || `${ext.namespace}.${ext.name}`,
          ...iconResult,
        });
      }

      this.logger.info(`Found ${results.length} icon themes for query="${query}"`);
      return results;
    } catch (err) {
      this.logger.warn(`OpenVSX icon search failed: ${err instanceof Error ? err.message : String(err)}`);
      return [];
    }
  }

  private async fetchThemeJson(namespace: string, name: string, version: string): Promise<VscodeThemeJson | null> {
    try {
      // Get extension metadata to find theme contribution path
      const metaUrl = `${OPENVSX_API}/${namespace}/${name}/${version}`;
      const metaRes = await fetch(metaUrl);
      if (!metaRes.ok) return null;
      const meta = (await metaRes.json()) as { files?: Record<string, string>; downloads?: Record<string, string> };

      // Try to get the package.json to find theme paths
      const packageJsonUrl = meta.files?.['package.json'];
      if (!packageJsonUrl) return null;
      const pkgRes = await fetch(packageJsonUrl);
      if (!pkgRes.ok) return null;
      const pkg = (await pkgRes.json()) as VsixPackageJson;

      const themeContrib = pkg.contributes?.themes?.[0];
      if (!themeContrib?.path) return null;

      // Fetch the actual theme JSON
      const themePath = themeContrib.path.replace(/^\.\//, '');
      const themeFileUrl = meta.files?.[themePath];
      if (!themeFileUrl) return null;
      const themeRes = await fetch(themeFileUrl);
      if (!themeRes.ok) return null;
      return (await themeRes.json()) as VscodeThemeJson;
    } catch {
      return null;
    }
  }

  private async fetchAndConvertIconTheme(
    namespace: string,
    name: string,
    version: string,
  ): Promise<{ definition: Record<string, unknown>; assets: Record<string, string>; fallback: Record<string, unknown> } | null> {
    try {
      const metaUrl = `${OPENVSX_API}/${namespace}/${name}/${version}`;
      const metaRes = await fetch(metaUrl);
      if (!metaRes.ok) return null;
      const meta = (await metaRes.json()) as { files?: Record<string, string> };

      const packageJsonUrl = meta.files?.['package.json'];
      if (!packageJsonUrl) return null;
      const pkgRes = await fetch(packageJsonUrl);
      if (!pkgRes.ok) return null;
      const pkg = (await pkgRes.json()) as VsixPackageJson;

      const iconContrib = pkg.contributes?.iconThemes?.[0];
      if (!iconContrib?.path) return null;

      const iconPath = iconContrib.path.replace(/^\.\//, '');
      const iconFileUrl = meta.files?.[iconPath];
      if (!iconFileUrl) return null;
      const iconRes = await fetch(iconFileUrl);
      if (!iconRes.ok) return null;
      const iconManifest = (await iconRes.json()) as VscodeIconThemeJson;

      const baseUrl = iconFileUrl.substring(0, iconFileUrl.lastIndexOf('/') + 1);

      return this.iconConverter.convert(iconManifest, async (assetPath: string) => {
        try {
          const assetUrl = new URL(assetPath, baseUrl).href;
          const assetRes = await fetch(assetUrl);
          if (!assetRes.ok) return null;
          const buffer = await assetRes.arrayBuffer();
          const base64 = Buffer.from(buffer).toString('base64');
          const mime = assetPath.endsWith('.svg') ? 'image/svg+xml' : 'image/png';
          return `data:${mime};base64,${base64}`;
        } catch {
          return null;
        }
      });
    } catch {
      return null;
    }
  }
}
