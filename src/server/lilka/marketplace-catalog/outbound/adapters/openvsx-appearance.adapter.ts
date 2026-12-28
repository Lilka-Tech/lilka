import { Injectable, Optional } from '@nestjs/common';
import JSZip from 'jszip';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { EnvAdapter } from '@/server/shared/modules/env/env.adapter';
import type {
  OpenVsxAppearanceListing,
  OpenVsxAppearanceType,
  SearchOpenVsxAppearancesInput,
  SearchOpenVsxAppearancesOutput,
} from '../../domain/openvsx-appearance.schema';
import { type ConvertedLilkaIconTheme, VscodeIconConverter, type VscodeIconThemeJson } from '../mappers/vscode-icon.converter';
import { type ConvertedLilkaTheme, parseJsonc, VscodeThemeConverter, type VscodeThemeJson } from '../mappers/vscode-theme.converter';

const DEFAULT_OPEN_VSX_BASE_URL = 'https://open-vsx.org/api';
const SEARCH_TIMEOUT_MS = 10_000;
const METADATA_TIMEOUT_MS = 10_000;
const VSIX_DOWNLOAD_TIMEOUT_MS = 20_000;
const MAX_VSIX_BYTES = 32 * 1024 * 1024;
const MAX_ICON_ASSET_BYTES = 256 * 1024;
const MAX_THEME_INCLUDE_DEPTH = 5;

const SAFE_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

type OpenVsxExtensionSummary = {
  namespace: string;
  name: string;
  displayName?: string;
  description?: string;
  version: string;
  deprecated?: boolean;
  downloadCount?: number;
  timestamp?: string;
  categories?: string[];
  files?: Record<string, string> & { download?: string; icon?: string };
};

type OpenVsxSearchResponse = {
  extensions?: unknown[];
};

type VsixPackageJson = {
  displayName?: string;
  description?: string;
  contributes?: {
    themes?: Array<{ label?: string; uiTheme?: string; path?: string }>;
    iconThemes?: Array<{ label?: string; id?: string; path?: string }>;
  };
};

export type ResolvedOpenVsxTheme = ConvertedLilkaTheme & {
  marketplaceId: string;
  extensionId: string;
  version: string;
  name: string;
  description: string;
};

export type ResolvedOpenVsxIcon = ConvertedLilkaIconTheme & {
  marketplaceId: string;
  extensionId: string;
  version: string;
  name: string;
  description: string;
};

@Injectable()
export class OpenVsxAppearanceAdapter {
  constructor(
    @InjectPinoLogger(OpenVsxAppearanceAdapter.name)
    private readonly logger: PinoLogger,
    private readonly themeConverter: VscodeThemeConverter,
    private readonly iconConverter: VscodeIconConverter,
    @Optional() private readonly env?: EnvAdapter,
  ) {}

  async search(input: SearchOpenVsxAppearancesInput): Promise<SearchOpenVsxAppearancesOutput> {
    const query = input.query.trim();
    if (query.length < 2) {
      return { items: [], degraded: false };
    }

    const requestedTypes = new Set<OpenVsxAppearanceType>(input.types && input.types.length > 0 ? input.types : ['theme', 'iconTheme']);
    const wantsThemes = requestedTypes.has('theme');
    const wantsIcons = requestedTypes.has('iconTheme');
    const fetchSize = Math.min(Math.max(input.limit * 2, 24), 60);

    const searches: Array<Promise<{ kind: 'primary' | 'icon'; extensions: OpenVsxExtensionSummary[]; failed: boolean }>> = [
      this.searchExtensions(query, fetchSize, 'Themes').then((result) => ({ kind: 'primary', ...result })),
    ];

    if (wantsIcons && !query.toLowerCase().includes('icon')) {
      searches.push(this.searchExtensions(`${query} icon`, Math.min(fetchSize, 20), 'Themes').then((result) => ({ kind: 'icon', ...result })));
    }

    const settled = await Promise.all(searches);
    const primary = settled.find((entry) => entry.kind === 'primary');
    const iconSearch = settled.find((entry) => entry.kind === 'icon');
    const allFailed = settled.every((entry) => entry.failed);

    if (allFailed) {
      return { items: [], degraded: true };
    }

    const listings: OpenVsxAppearanceListing[] = [];
    const seen = new Set<string>();

    const pushListing = (extension: OpenVsxExtensionSummary, type: OpenVsxAppearanceType) => {
      if (extension.deprecated) return;
      const key = `${type}:${extension.namespace.toLowerCase()}.${extension.name.toLowerCase()}`;
      if (seen.has(key)) return;
      seen.add(key);
      listings.push(toAppearanceListing(extension, type));
    };

    for (const extension of primary?.extensions ?? []) {
      const iconOnly = looksLikeIconOnlyExtension(extension);
      if (iconOnly) {
        if (wantsIcons) pushListing(extension, 'iconTheme');
        continue;
      }
      if (wantsThemes) {
        pushListing(extension, 'theme');
      } else if (wantsIcons && looksLikeIconExtension(extension)) {
        pushListing(extension, 'iconTheme');
      }
    }

    if (wantsIcons) {
      for (const extension of iconSearch?.extensions ?? []) {
        if (looksLikeIconExtension(extension)) {
          pushListing(extension, 'iconTheme');
        }
      }
    }

    return {
      items: listings.slice(0, input.limit),
      degraded: settled.some((entry) => entry.failed),
    };
  }

  async resolveTheme(id: string, requestedVersion?: string): Promise<ResolvedOpenVsxTheme | null> {
    const parsed = parseOpenVsxId(id);
    if (!parsed) return null;

    const extension = await this.fetchExtensionMetadata(parsed.namespace, parsed.name, requestedVersion);
    if (!extension) return null;

    const vsix = await this.downloadVsix(extension);
    if (!vsix) return null;

    const themes = vsix.packageJson.contributes?.themes ?? [];
    for (const themeContrib of themes) {
      if (!themeContrib?.path) continue;
      const themeJson = await this.readThemeJsonWithIncludes(vsix.zip, themeContrib.path, 0, new Set());
      if (!themeJson) continue;

      const converted = this.themeConverter.convert(themeJson, themeContrib.uiTheme);
      if (Object.keys(converted.tokens).length > 0) {
        return {
          marketplaceId: canonicalOpenVsxId(extension.namespace, extension.name),
          extensionId: `${extension.namespace}.${extension.name}`,
          version: extension.version,
          name: extension.displayName || vsix.packageJson.displayName || themeContrib.label || extension.name,
          description: extension.description || vsix.packageJson.description || `${extension.namespace}.${extension.name}`,
          ...converted,
        };
      }
    }

    return null;
  }

  async resolveIcon(id: string, requestedVersion?: string): Promise<ResolvedOpenVsxIcon | null> {
    const parsed = parseOpenVsxId(id);
    if (!parsed) return null;

    const extension = await this.fetchExtensionMetadata(parsed.namespace, parsed.name, requestedVersion);
    if (!extension) return null;

    const vsix = await this.downloadVsix(extension);
    if (!vsix) return null;

    const iconThemes = vsix.packageJson.contributes?.iconThemes ?? [];
    for (const iconContrib of iconThemes) {
      if (!iconContrib?.path) continue;

      for (const candidatePath of vsixPathCandidates(iconContrib.path)) {
        const iconManifest = await readZipJsonc<VscodeIconThemeJson>(vsix.zip, candidatePath);
        if (!iconManifest) continue;

        const iconBaseDir = vsixDirname(normalizeVsixPath(candidatePath));
        const converted = await this.iconConverter.convert(iconManifest, async (assetPath: string) => {
          const buffer = await readZipAsset(vsix.zip, iconBaseDir, assetPath);
          if (!buffer || buffer.byteLength === 0 || buffer.byteLength > MAX_ICON_ASSET_BYTES) return null;
          const mime = mimeFromPath(assetPath);
          if (!mime) return null;
          return `data:${mime};base64,${buffer.toString('base64')}`;
        });

        if (Object.keys(converted.assets).length > 0) {
          return {
            marketplaceId: canonicalOpenVsxId(extension.namespace, extension.name),
            extensionId: `${extension.namespace}.${extension.name}`,
            version: extension.version,
            name: extension.displayName || vsix.packageJson.displayName || iconContrib.label || extension.name,
            description: extension.description || vsix.packageJson.description || `${extension.namespace}.${extension.name}`,
            ...converted,
          };
        }
      }
    }

    return null;
  }

  private resolveBaseUrl(): string {
    const configured = process.env.OPEN_VSX_BASE_URL?.trim() || this.safeEnvBaseUrl() || DEFAULT_OPEN_VSX_BASE_URL;
    return configured.replace(/\/+$/, '');
  }

  private safeEnvBaseUrl(): string | null {
    try {
      return this.env?.openVsxBaseUrl?.trim() || null;
    } catch {
      return null;
    }
  }

  private async searchExtensions(query: string, size: number, category?: string): Promise<{ extensions: OpenVsxExtensionSummary[]; failed: boolean }> {
    const baseUrl = this.resolveBaseUrl();
    const url = new URL(`${baseUrl}/-/search`);
    url.searchParams.set('query', query);
    url.searchParams.set('size', String(size));
    if (category) url.searchParams.set('category', category);

    try {
      const response = await fetch(url.toString(), {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
      });
      if (!response.ok) {
        this.logger.warn(`Open VSX search HTTP ${response.status} for query="${query}"`);
        return { extensions: [], failed: true };
      }
      const payload = (await response.json()) as OpenVsxSearchResponse;
      const extensions = Array.isArray(payload?.extensions) ? payload.extensions.filter(isOpenVsxExtensionSummary) : [];
      return { extensions, failed: false };
    } catch (error) {
      this.logger.warn(`Open VSX search failed for query="${query}": ${error instanceof Error ? error.message : String(error)}`);
      return { extensions: [], failed: true };
    }
  }

  private async fetchExtensionMetadata(namespace: string, name: string, requestedVersion?: string): Promise<OpenVsxExtensionSummary | null> {
    const baseUrl = this.resolveBaseUrl();
    const urls: string[] = [];
    if (requestedVersion && SAFE_SEGMENT.test(requestedVersion)) {
      urls.push(`${baseUrl}/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}/${encodeURIComponent(requestedVersion)}`);
    }
    urls.push(`${baseUrl}/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}/latest`);

    for (const url of urls) {
      try {
        const response = await fetch(url, {
          headers: { accept: 'application/json' },
          signal: AbortSignal.timeout(METADATA_TIMEOUT_MS),
        });
        if (!response.ok) continue;
        const data: unknown = await response.json();
        if (isOpenVsxExtensionSummary(data)) return data;
      } catch (error) {
        this.logger.warn(`Open VSX metadata lookup failed (${url}): ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    return null;
  }

  private async downloadVsix(extension: OpenVsxExtensionSummary): Promise<{ zip: JSZip; packageJson: VsixPackageJson } | null> {
    const downloadUrl = extension.files?.download;
    if (!downloadUrl || !this.isAllowedDownloadUrl(downloadUrl)) {
      this.logger.warn(`Open VSX download URL missing or disallowed for ${extension.namespace}.${extension.name}@${extension.version}`);
      return null;
    }

    try {
      const response = await fetch(downloadUrl, {
        signal: AbortSignal.timeout(VSIX_DOWNLOAD_TIMEOUT_MS),
      });
      if (!response.ok) {
        this.logger.warn(`Open VSX VSIX download HTTP ${response.status} for ${extension.namespace}.${extension.name}@${extension.version}`);
        return null;
      }
      const declaredLength = Number(response.headers.get('content-length') ?? 0);
      if (declaredLength > MAX_VSIX_BYTES) {
        this.logger.warn(`Open VSX VSIX exceeds size cap (${declaredLength} bytes) for ${extension.namespace}.${extension.name}`);
        return null;
      }
      const bytes = await response.arrayBuffer();
      if (bytes.byteLength === 0 || bytes.byteLength > MAX_VSIX_BYTES) {
        this.logger.warn(`Open VSX VSIX invalid size (${bytes.byteLength} bytes) for ${extension.namespace}.${extension.name}`);
        return null;
      }

      const zip = await JSZip.loadAsync(bytes);
      const packageJson = (await readZipJsonc<VsixPackageJson>(zip, 'extension/package.json')) ?? (await readZipJsonc<VsixPackageJson>(zip, 'package.json'));
      if (!packageJson || typeof packageJson !== 'object') return null;
      return { zip, packageJson };
    } catch (error) {
      this.logger.warn(
        `Open VSX VSIX processing failed for ${extension.namespace}.${extension.name}@${extension.version}: ${error instanceof Error ? error.message : String(error)}`,
      );
      return null;
    }
  }

  private isAllowedDownloadUrl(rawUrl: string): boolean {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol === 'https:') return true;
      const baseOrigin = new URL(this.resolveBaseUrl()).origin;
      return parsed.protocol === 'http:' && parsed.origin === baseOrigin;
    } catch {
      return false;
    }
  }

  private async readThemeJsonWithIncludes(zip: JSZip, rawThemePath: string, depth: number, visited: Set<string>): Promise<VscodeThemeJson | null> {
    if (depth > MAX_THEME_INCLUDE_DEPTH) return null;

    let matchedPath: string | null = null;
    let themeJson: VscodeThemeJson | null = null;
    for (const candidate of vsixPathCandidates(rawThemePath)) {
      const normalized = normalizeVsixPath(candidate);
      if (visited.has(normalized)) continue;
      const parsed = await readZipJsonc<VscodeThemeJson>(zip, normalized);
      if (parsed && typeof parsed === 'object') {
        matchedPath = normalized;
        themeJson = parsed;
        break;
      }
    }

    if (!matchedPath || !themeJson) return null;
    visited.add(matchedPath);

    if (typeof themeJson.include === 'string' && themeJson.include.trim()) {
      const baseDir = vsixDirname(matchedPath);
      const includePath = joinVsixPath(baseDir, themeJson.include.trim());
      const parent = await this.readThemeJsonWithIncludes(zip, includePath, depth + 1, visited);
      if (parent) {
        return {
          ...parent,
          ...themeJson,
          colors: { ...(parent.colors ?? {}), ...(themeJson.colors ?? {}) },
          tokenColors: [...(parent.tokenColors ?? []), ...(themeJson.tokenColors ?? [])],
        };
      }
    }

    return themeJson;
  }
}

export function canonicalOpenVsxId(namespace: string, name: string): string {
  return `open-vsx.${namespace}.${name}`;
}

export function parseOpenVsxId(rawId: string): { namespace: string; name: string } | null {
  const trimmed = rawId.trim().replace(/^(?:open-vsx\.|openvsx:)/i, '');
  const dotIndex = trimmed.indexOf('.');
  if (dotIndex <= 0) return null;
  const namespace = trimmed.slice(0, dotIndex);
  const name = trimmed.slice(dotIndex + 1);
  if (!SAFE_SEGMENT.test(namespace) || !SAFE_SEGMENT.test(name)) return null;
  return { namespace, name };
}

function toAppearanceListing(extension: OpenVsxExtensionSummary, type: OpenVsxAppearanceType): OpenVsxAppearanceListing {
  const tags = new Set<string>(['open-vsx', 'vscode', type === 'theme' ? 'theme' : 'icons']);
  for (const category of extension.categories ?? []) {
    const normalized = category.trim().toLowerCase();
    if (normalized) tags.add(normalized);
  }
  const parsedDate = extension.timestamp ? Date.parse(extension.timestamp) : Number.NaN;
  return {
    id: canonicalOpenVsxId(extension.namespace, extension.name),
    extensionId: `${extension.namespace}.${extension.name}`,
    type,
    name: extension.displayName?.trim() || extension.name,
    description: extension.description?.trim() || `${extension.namespace}.${extension.name}`,
    version: extension.version,
    publisher: extension.namespace,
    downloads: typeof extension.downloadCount === 'number' && Number.isFinite(extension.downloadCount) ? Math.max(0, Math.round(extension.downloadCount)) : 0,
    publishedAt: Number.isNaN(parsedDate) ? new Date(0).toISOString() : new Date(parsedDate).toISOString(),
    tags: [...tags].slice(0, 10),
    iconUrl: typeof extension.files?.icon === 'string' ? extension.files.icon : null,
  };
}

function extensionText(extension: OpenVsxExtensionSummary): string {
  return `${extension.displayName ?? ''} ${extension.name} ${extension.description ?? ''}`.toLowerCase();
}

function extensionCategories(extension: OpenVsxExtensionSummary): string[] {
  return (extension.categories ?? []).map((category) => category.toLowerCase());
}

function looksLikeIconExtension(extension: OpenVsxExtensionSummary): boolean {
  const text = extensionText(extension);
  if (extensionCategories(extension).some((category) => category.includes('icon'))) return true;
  return /\bicons?\b/.test(text) || text.includes('icon theme') || text.includes('icon pack') || text.includes('file icon');
}

function looksLikeIconOnlyExtension(extension: OpenVsxExtensionSummary): boolean {
  const categories = extensionCategories(extension);
  const hasIconCategory = categories.some((category) => category.includes('icon'));
  const hasColorThemeCategory = categories.some((category) => category === 'themes' || category.includes('color'));
  if (hasIconCategory && !hasColorThemeCategory) return true;

  const title = `${extension.displayName ?? ''} ${extension.name}`.toLowerCase();
  const desc = (extension.description ?? '').toLowerCase();
  const mentionsIcon = /\bicons?\b/.test(title) || desc.includes('icon theme') || desc.includes('file icon') || desc.includes('icon pack');
  if (!mentionsIcon) return false;

  const mentionsColorTheme =
    title.includes('color theme') ||
    title.includes('theme & icon') ||
    title.includes('theme and icon') ||
    desc.includes('color theme') ||
    desc.includes('syntax theme');
  return !mentionsColorTheme;
}

function isOpenVsxExtensionSummary(value: unknown): value is OpenVsxExtensionSummary {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<OpenVsxExtensionSummary>;
  return (
    typeof candidate.namespace === 'string' &&
    SAFE_SEGMENT.test(candidate.namespace) &&
    typeof candidate.name === 'string' &&
    SAFE_SEGMENT.test(candidate.name) &&
    typeof candidate.version === 'string' &&
    candidate.version.trim().length > 0
  );
}

function normalizeVsixPath(rawPath: string): string {
  const parts: string[] = [];
  for (const part of rawPath.replace(/\\/g, '/').replace(/^\/+/, '').split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      parts.pop();
      continue;
    }
    parts.push(part);
  }
  return parts.join('/');
}

function joinVsixPath(baseDir: string, relativePath: string): string {
  const normalizedRelative = normalizeVsixPath(relativePath);
  if (!baseDir || relativePath.startsWith('/')) return normalizedRelative;
  return normalizeVsixPath(`${baseDir}/${normalizedRelative}`);
}

function vsixDirname(filePath: string): string {
  const normalized = normalizeVsixPath(filePath);
  const slash = normalized.lastIndexOf('/');
  return slash === -1 ? '' : normalized.slice(0, slash);
}

function vsixPathCandidates(rawPath: string): string[] {
  const normalized = normalizeVsixPath(rawPath);
  const candidates = new Set<string>([normalized, joinVsixPath('extension', normalized)]);
  if (normalized.startsWith('extension/')) {
    candidates.add(normalized.slice('extension/'.length));
  }
  if (normalized.endsWith('.modified.json')) {
    const sourcePath = normalized.replace(/\.modified\.json$/, '.json');
    candidates.add(sourcePath);
    candidates.add(joinVsixPath('extension', sourcePath));
  }
  return [...candidates];
}

function findZipEntry(zip: JSZip, targetPath: string): JSZip.JSZipObject | null {
  const direct = zip.file(targetPath);
  if (direct && !direct.dir) return direct;

  const lowerTarget = targetPath.toLowerCase();
  for (const [name, entry] of Object.entries(zip.files)) {
    if (!entry.dir && normalizeVsixPath(name).toLowerCase() === lowerTarget) {
      return entry;
    }
  }
  return null;
}

async function readZipJsonc<T>(zip: JSZip, targetPath: string): Promise<T | null> {
  const entry = findZipEntry(zip, targetPath);
  if (!entry) return null;
  const text = await entry.async('string');
  return parseJsonc<T>(text);
}

async function readZipAsset(zip: JSZip, iconBaseDir: string, assetPath: string): Promise<Buffer | null> {
  const normalizedAsset = assetPath.replace(/\\/g, '/');
  const candidates = [
    joinVsixPath(iconBaseDir, normalizedAsset),
    joinVsixPath('extension', normalizedAsset),
    normalizeVsixPath(normalizedAsset),
    joinVsixPath(vsixDirname(iconBaseDir), normalizedAsset),
  ];

  for (const candidate of candidates) {
    const entry = findZipEntry(zip, candidate);
    if (entry) {
      return entry.async('nodebuffer');
    }
  }
  return null;
}

function mimeFromPath(filePath: string): string | null {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.gif')) return 'image/gif';
  return null;
}
