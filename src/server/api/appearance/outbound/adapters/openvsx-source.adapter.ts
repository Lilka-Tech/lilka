import { inflateRawSync } from 'node:zlib';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ExternalCatalogHttpAdapter } from '@/server/api/catalog-publishing/outbound/adapters/external-catalog-http.adapter';
import { APPEARANCE_CATALOG_PLACEHOLDER_TOKENS } from '@/server/shared/marketplace/appearance-catalog.constants';
import { EnvAdapter } from '@/server/shared/modules/env/env.adapter';
import {
  AppearanceSourceContract,
  type AppearanceSourceIconResult,
  type AppearanceSourceThemeResult,
  type OpenVsxExtensionSummary,
} from '../../domain/contracts/appearance-source.contract';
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

type OpenVsxExtensionMetadata = {
  files?: Record<string, string> & { download?: string };
};

type VsixPackageJson = {
  contributes?: {
    themes?: Array<{ label?: string; uiTheme?: string; path?: string }>;
    iconThemes?: Array<{ label?: string; id?: string; path?: string }>;
  };
};

@Injectable()
export class OpenVsxSourceAdapter extends AppearanceSourceContract {
  constructor(
    @InjectPinoLogger(OpenVsxSourceAdapter.name)
    private readonly logger: PinoLogger,
    private readonly themeConverter: VscodeThemeConverter,
    private readonly iconConverter: VscodeIconConverter,
    private readonly httpClient: ExternalCatalogHttpAdapter,
    private readonly env: EnvAdapter,
  ) {
    super();
  }

  async listThemes(query: string, limit: number): Promise<AppearanceSourceThemeResult[]> {
    const extensions = await this.searchExtensions(query, limit, 'Themes');
    return extensions.filter((extension) => !looksLikeIconOnlyExtension(extension)).map((extension) => this.toThemeListing(extension));
  }

  async listIcons(query: string, limit: number): Promise<AppearanceSourceIconResult[]> {
    const extensions = await this.searchExtensions(query, Math.max(limit * 4, 24));
    return extensions
      .filter((extension) => looksLikeIconExtension(extension))
      .slice(0, limit)
      .map((extension) => this.toIconListing(extension));
  }

  async resolveTheme(ref: string): Promise<AppearanceSourceThemeResult | null> {
    const extension = await this.fetchExtensionByRef(ref, 'Themes');
    if (!extension) return null;

    const themeResult = await this.fetchAndConvertTheme(extension);
    if (!themeResult || Object.keys(themeResult.tokens).length === 0) return null;

    return {
      ref: `openvsx:${extension.namespace}.${extension.name}`,
      name: extension.displayName || extension.name,
      description: extension.description || `${extension.namespace}.${extension.name}`,
      tokens: themeResult.tokens,
      editor: themeResult.editor,
      preview: null,
    };
  }

  async resolveIcon(ref: string): Promise<AppearanceSourceIconResult | null> {
    const extension = await this.fetchExtensionByRef(ref, 'Icon Themes');
    if (!extension) return null;

    const iconResult = await this.fetchAndConvertIconTheme(extension);
    if (!iconResult) return null;

    return {
      ref: `openvsx:${extension.namespace}.${extension.name}`,
      name: extension.displayName || extension.name,
      description: extension.description || `${extension.namespace}.${extension.name}`,
      ...iconResult,
    };
  }

  private async searchExtensions(query: string, limit: number, category?: string): Promise<OpenVsxExtensionSummary[]> {
    if (query.trim().length < 2) return [];
    try {
      const params: Record<string, string | number> = { query, size: limit };
      if (category) params.category = category;
      const data = await this.httpClient.getJson<unknown>(`${this.env.openVsxBaseUrl}/-/search`, params);
      if (!isOpenVsxSearchResult(data)) return [];
      const extensions = (data.extensions ?? []).slice(0, limit);
      this.logger.info(`Found ${extensions.length} openvsx listings for query="${query}"${category ? ` category="${category}"` : ''}`);
      return extensions;
    } catch (err) {
      this.logger.warn(`OpenVSX search failed: ${err instanceof Error ? err.message : String(err)}`);
      return [];
    }
  }

  private toThemeListing(extension: OpenVsxExtensionSummary): AppearanceSourceThemeResult {
    return {
      ref: `openvsx:${extension.namespace}.${extension.name}`,
      name: extension.displayName || extension.name,
      description: extension.description || `${extension.namespace}.${extension.name}`,
      tokens: { ...APPEARANCE_CATALOG_PLACEHOLDER_TOKENS },
      editor: null,
      preview: null,
    };
  }

  private toIconListing(extension: OpenVsxExtensionSummary): AppearanceSourceIconResult {
    return {
      ref: `openvsx:${extension.namespace}.${extension.name}`,
      name: extension.displayName || extension.name,
      description: extension.description || `${extension.namespace}.${extension.name}`,
      definition: { ...APPEARANCE_CATALOG_PLACEHOLDER_TOKENS },
      assets: {},
      fallback: null,
    };
  }

  private async fetchExtensionByRef(ref: string, category: 'Themes' | 'Icon Themes'): Promise<OpenVsxExtensionSummary | null> {
    const parsed = parseOpenVsxRef(ref);
    if (!parsed) return null;

    try {
      const latest = await this.httpClient.getJson<OpenVsxExtensionSummary>(`${this.env.openVsxBaseUrl}/${parsed.namespace}/${parsed.name}/latest`);
      if (isOpenVsxExtensionSummary(latest)) return latest;
    } catch (err) {
      this.logger.warn(`OpenVSX latest lookup failed for ${ref}: ${err instanceof Error ? err.message : String(err)}`);
    }

    const results = category === 'Icon Themes' ? await this.searchExtensions(parsed.name, 8) : await this.searchExtensions(parsed.name, 8, category);
    return results.find((extension) => extension.namespace === parsed.namespace && extension.name === parsed.name) ?? null;
  }

  private async fetchAndConvertTheme(
    extension: OpenVsxExtensionSummary,
  ): Promise<{ tokens: Record<string, string>; editor: Record<string, unknown> | null } | null> {
    try {
      const vsix = await this.downloadAndReadVsix(extension);
      if (!vsix) return null;
      const pkg = vsix.packageJson;

      for (const themeContrib of pkg.contributes?.themes ?? []) {
        if (!themeContrib?.path) continue;

        for (const candidatePath of themePathCandidates(themeContrib.path)) {
          const themeJson = vsix.archive.readJson<VscodeThemeJson>(candidatePath);
          if (!themeJson) continue;

          const converted = this.themeConverter.convert(themeJson);
          if (Object.keys(converted.tokens).length > 0) {
            return converted;
          }
        }
      }

      return null;
    } catch (err) {
      this.logger.warn(`OpenVSX theme conversion failed for ${extension.namespace}.${extension.name}: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  }

  private async fetchAndConvertIconTheme(
    extension: OpenVsxExtensionSummary,
  ): Promise<{ definition: Record<string, unknown>; assets: Record<string, string>; fallback: Record<string, unknown> } | null> {
    try {
      const vsix = await this.downloadAndReadVsix(extension);
      if (!vsix) return null;
      const pkg = vsix.packageJson;
      for (const iconContrib of pkg.contributes?.iconThemes ?? []) {
        if (!iconContrib?.path) continue;

        for (const candidatePath of themePathCandidates(iconContrib.path)) {
          const iconManifest = vsix.archive.readJson<VscodeIconThemeJson>(candidatePath);
          if (!iconManifest) continue;

          const iconBasePath = dirname(normalizeVsixPath(candidatePath));
          const converted = await this.iconConverter.convert(iconManifest, async (assetPath: string) => {
            try {
              const buffer = this.readIconAsset(vsix.archive, iconBasePath, assetPath);
              if (!buffer) return null;
              return `data:${mimeFromPath(assetPath)};base64,${buffer.toString('base64')}`;
            } catch {
              return null;
            }
          });

          if (converted && Object.keys(converted.assets).length > 0) {
            return converted;
          }
        }
      }

      return null;
    } catch (err) {
      this.logger.warn(`OpenVSX icon conversion failed for ${extension.namespace}.${extension.name}: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  }

  private readIconAsset(archive: VsixArchive, iconBasePath: string, assetPath: string): Buffer | null {
    const normalizedAssetPath = assetPath.replace(/\\/g, '/');
    const candidates = [
      joinVsixPath(iconBasePath, normalizedAssetPath),
      joinVsixPath('extension', normalizedAssetPath),
      normalizeVsixPath(normalizedAssetPath),
      joinVsixPath(dirname(iconBasePath), normalizedAssetPath),
    ];

    for (const candidate of candidates) {
      const buffer = archive.readBinary(candidate);
      if (buffer) return buffer;
    }

    return null;
  }

  private async downloadAndReadVsix(extension: OpenVsxExtensionSummary): Promise<{ archive: VsixArchive; packageJson: VsixPackageJson } | null> {
    const downloadUrl = await this.resolveDownloadUrl(extension);
    if (!downloadUrl) return null;

    const bytes = await this.httpClient.getArrayBuffer(downloadUrl);
    if (!bytes) {
      this.logger.warn(`OpenVSX VSIX download failed for ${extension.namespace}.${extension.name}@${extension.version}`);
      return null;
    }

    try {
      const archive = VsixArchive.from(bytes);
      const packageJson = archive.readJson<VsixPackageJson>('package.json');
      if (!isVsixPackageJson(packageJson)) return null;
      return { archive, packageJson };
    } catch (err) {
      this.logger.warn(
        `Invalid OpenVSX VSIX package ${extension.namespace}.${extension.name}@${extension.version}: ${err instanceof Error ? err.message : String(err)}`,
      );
      return null;
    }
  }

  private async resolveDownloadUrl(extension: OpenVsxExtensionSummary): Promise<string | null> {
    if (extension.files?.download) return extension.files.download;

    const meta = await this.httpClient.getJson<OpenVsxExtensionMetadata>(
      `${this.env.openVsxBaseUrl}/${extension.namespace}/${extension.name}/${extension.version}`,
    );
    return meta?.files?.download ?? null;
  }
}

function themePathCandidates(path: string): string[] {
  const normalized = path.replace(/^\.\//, '');
  const candidates = [normalized, `extension/${normalized}`, joinVsixPath('extension', normalized)];
  if (normalized.endsWith('.modified.json')) {
    const sourcePath = normalized.replace(/\.modified\.json$/, '.json');
    candidates.push(sourcePath, `extension/${sourcePath}`, joinVsixPath('extension', sourcePath));
  }
  return candidates;
}

function looksLikeIconExtension(extension: OpenVsxExtensionSummary): boolean {
  return extensionText(extension).includes('icon') || extensionCategories(extension).some((category) => category.includes('icon'));
}

function looksLikeIconOnlyExtension(extension: OpenVsxExtensionSummary): boolean {
  const categories = extensionCategories(extension);
  const hasIconCategory = categories.some((category) => category.includes('icon'));
  const hasColorThemeCategory = categories.some((category) => category === 'themes' || category.includes('color'));
  if (hasIconCategory && !hasColorThemeCategory) return true;

  const label = extensionText(extension);
  return label.includes('icon') && !label.includes('color theme') && !label.includes('syntax theme');
}

function extensionText(extension: OpenVsxExtensionSummary): string {
  return `${extension.displayName ?? ''} ${extension.name} ${extension.description ?? ''}`.toLowerCase();
}

function extensionCategories(extension: OpenVsxExtensionSummary): string[] {
  return (extension.categories ?? []).map((category) => category.toLowerCase());
}

function parseOpenVsxRef(ref: string): { namespace: string; name: string } | null {
  const raw = ref.replace(/^openvsx:/, '');
  const dot = raw.indexOf('.');
  if (dot <= 0) return null;
  return { namespace: raw.slice(0, dot), name: raw.slice(dot + 1) };
}

function isOpenVsxExtensionSummary(value: unknown): value is OpenVsxExtensionSummary {
  if (!value || typeof value !== 'object') return false;
  const extension = value as OpenVsxExtensionSummary;
  return (
    typeof extension.namespace === 'string' &&
    typeof extension.name === 'string' &&
    typeof extension.version === 'string' &&
    isOptionalString(extension.displayName) &&
    isOptionalString(extension.description)
  );
}

function isOpenVsxSearchResult(value: unknown): value is OpenVsxSearchResult {
  if (!value || typeof value !== 'object') return false;
  const extensions = (value as OpenVsxSearchResult).extensions;
  return (
    extensions === undefined ||
    (Array.isArray(extensions) &&
      extensions.every(
        (extension) =>
          typeof extension.namespace === 'string' &&
          typeof extension.name === 'string' &&
          typeof extension.version === 'string' &&
          isOptionalString(extension.displayName) &&
          isOptionalString(extension.description) &&
          isOptionalStringArray(extension.categories),
      ))
  );
}

function isOptionalString(value: unknown): value is string | undefined {
  return value === undefined || typeof value === 'string';
}

function isOptionalStringArray(value: unknown): value is string[] | undefined {
  return value === undefined || (Array.isArray(value) && value.every((item) => typeof item === 'string'));
}

function isVsixPackageJson(value: unknown): value is VsixPackageJson {
  if (!value || typeof value !== 'object') return false;
  const contributes = (value as VsixPackageJson).contributes;
  return Boolean(contributes?.themes?.length || contributes?.iconThemes?.length);
}

function normalizeVsixPath(path: string): string {
  const parts: string[] = [];
  for (const part of path.replace(/\\/g, '/').replace(/^\/+/, '').split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      parts.pop();
      continue;
    }
    parts.push(part);
  }
  return parts.join('/');
}

function joinVsixPath(basePath: string, path: string): string {
  const normalizedPath = normalizeVsixPath(path);
  if (!basePath || path.startsWith('/')) return normalizedPath;
  return normalizeVsixPath(`${basePath}/${normalizedPath}`);
}

function dirname(path: string): string {
  const normalized = normalizeVsixPath(path);
  const index = normalized.lastIndexOf('/');
  return index === -1 ? '' : normalized.slice(0, index);
}

function mimeFromPath(path: string): string {
  const normalized = path.toLowerCase();
  if (normalized.endsWith('.svg')) return 'image/svg+xml';
  if (normalized.endsWith('.webp')) return 'image/webp';
  if (normalized.endsWith('.jpg') || normalized.endsWith('.jpeg')) return 'image/jpeg';
  return 'image/png';
}

class VsixArchive {
  private constructor(private readonly files: Map<string, Buffer>) {}

  static from(bytes: ArrayBuffer): VsixArchive {
    const buffer = Buffer.from(bytes);
    const entries = readZipEntries(buffer);
    const files = new Map<string, Buffer>();

    for (const entry of entries) {
      if (entry.name.endsWith('/')) continue;
      const normalizedName = normalizeVsixPath(entry.name);
      files.set(normalizedName, entry.content);
      if (normalizedName.startsWith('extension/')) {
        files.set(normalizedName.slice('extension/'.length), entry.content);
      }
    }

    if (!files.has('package.json')) {
      throw new Error('Missing package.json');
    }

    return new VsixArchive(files);
  }

  readJson<T>(path: string): T | null {
    const binary = this.readBinary(path);
    if (!binary) return null;
    const text = binary.toString('utf8');
    try {
      return JSON.parse(text) as T;
    } catch {
      try {
        return JSON.parse(text.replace(/,\s*([}\]])/g, '$1')) as T;
      } catch {
        return null;
      }
    }
  }

  readBinary(path: string): Buffer | null {
    return this.files.get(normalizeVsixPath(path)) ?? null;
  }
}

type ZipEntry = {
  name: string;
  content: Buffer;
};

function readZipEntries(buffer: Buffer): ZipEntry[] {
  const eocdOffset = findEndOfCentralDirectory(buffer);
  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const centralDirectoryOffset = buffer.readUInt32LE(eocdOffset + 16);
  const entries: ZipEntry[] = [];
  let offset = centralDirectoryOffset;

  for (let index = 0; index < totalEntries; index += 1) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) {
      throw new Error('Invalid central directory header');
    }

    const compressionMethod = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const fileNameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localHeaderOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.toString('utf8', offset + 46, offset + 46 + fileNameLength);

    entries.push({
      name,
      content: readZipEntryContent(buffer, localHeaderOffset, compressionMethod, compressedSize),
    });

    offset += 46 + fileNameLength + extraLength + commentLength;
  }

  return entries;
}

function readZipEntryContent(buffer: Buffer, localHeaderOffset: number, compressionMethod: number, compressedSize: number): Buffer {
  if (buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
    throw new Error('Invalid local file header');
  }

  const fileNameLength = buffer.readUInt16LE(localHeaderOffset + 26);
  const extraLength = buffer.readUInt16LE(localHeaderOffset + 28);
  const dataStart = localHeaderOffset + 30 + fileNameLength + extraLength;
  const compressed = buffer.subarray(dataStart, dataStart + compressedSize);

  if (compressionMethod === 0) return Buffer.from(compressed);
  if (compressionMethod === 8) return inflateRawSync(compressed);
  throw new Error(`Unsupported zip compression method ${compressionMethod}`);
}

function findEndOfCentralDirectory(buffer: Buffer): number {
  const minOffset = Math.max(0, buffer.length - 65_557);
  for (let offset = buffer.length - 22; offset >= minOffset; offset -= 1) {
    if (buffer.readUInt32LE(offset) === 0x06054b50) {
      return offset;
    }
  }
  throw new Error('Missing end of central directory');
}
