import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { ResolvedIcon } from '@/server/shared/schemas/appearance-schemas';
import { AppearanceInstalledAssetHydratorContract } from '../../domain/contracts/appearance-installed-asset-hydrator.contract';
import type { AppearanceIconAssetHydrationInput } from '../../domain/dtos/appearance.dto';

const MAX_ICON_ASSET_BYTES = 1024 * 1024;

@Injectable()
export class AppearanceInstalledAssetHydratorAdapter implements AppearanceInstalledAssetHydratorContract {
  private static readonly IMAGE_DATA_URI_PATTERN = /^data:image\/(?:svg\+xml|png|jpe?g|webp|gif);base64,[a-z0-9+/=\s]+$/i;

  constructor(private readonly logger: PinoLogger) {}

  async hydrate(input: AppearanceIconAssetHydrationInput): Promise<ResolvedIcon> {
    this.logger.info(`hydrateAppearanceIconAsset input=${input.icon.type}:${input.theme.id}`);
    const result = await this.hydrateIcon(input);
    this.logger.info(`hydrateAppearanceIconAsset completed type=${result.type}`);
    return result;
  }

  private async hydrateIcon(input: AppearanceIconAssetHydrationInput): Promise<ResolvedIcon> {
    const { icon, theme } = input;
    if ((icon.type === 'svg' || icon.type === 'image') && icon.src) {
      if (this.isSafeImageDataUri(icon.src)) return icon;
      const mimeType = this.imageMimeType(icon.src);
      if (!mimeType) return this.fallbackIcon(icon.label);
      const dataUri = await this.readInstalledAssetAsDataUri(input, icon.src, mimeType);
      return dataUri ? { ...icon, src: dataUri } : this.fallbackIcon(icon.label);
    }

    if (icon.type === 'font' && icon.fontFamily) {
      const font = theme.definition?.fonts.find((candidate) => candidate.id === icon.fontFamily) ?? null;
      const source = font?.src[0] ?? null;
      if (!font || !source) return this.fallbackIcon(icon.label);
      const basePath = theme.path ? path.posix.dirname(this.normalizeSafeAssetPath(theme.path) ?? '') : '';
      const fontPath = this.normalizeSafeAssetPath(basePath ? path.posix.join(basePath, source.path) : source.path);
      if (!fontPath) return this.fallbackIcon(icon.label);
      const mimeType = this.fontMimeType(fontPath);
      const dataUri = await this.readInstalledAssetAsDataUri(input, fontPath, mimeType);
      return dataUri ? { ...icon, fontSrc: dataUri, fontFormat: source.format, fontWeight: font.weight, fontStyle: font.style } : this.fallbackIcon(icon.label);
    }

    return icon;
  }

  private async readInstalledAssetAsDataUri(input: AppearanceIconAssetHydrationInput, relativePath: string, mimeType: string): Promise<string | null> {
    const installedExtension = input.installedExtensions.find((extension) => extension.id === input.theme.sourceExtensionId);
    if (!installedExtension?.installedPath) return null;
    const normalizedPath = this.normalizeSafeAssetPath(relativePath);
    if (!normalizedPath) return null;
    const fullPath = path.resolve(installedExtension.installedPath, normalizedPath);
    const relative = path.relative(installedExtension.installedPath, fullPath);
    if (relative.startsWith('..') || path.isAbsolute(relative)) return null;
    const fileStat = await stat(fullPath).catch(() => null);
    if (!fileStat?.isFile() || fileStat.size > MAX_ICON_ASSET_BYTES) return null;
    const buffer = await readFile(fullPath);
    return `data:${mimeType};base64,${buffer.toString('base64')}`;
  }

  private normalizeSafeAssetPath(value: string): string | null {
    const normalized = value.trim().replace(/\\/g, '/').replace(/^\.\//, '');
    if (!normalized || /^[a-z][a-z0-9+.-]*:/i.test(normalized) || normalized.startsWith('//')) return null;
    const segments = normalized.split('/').filter(Boolean);
    if (segments.length === 0 || segments.some((segment) => segment === '.' || segment === '..')) return null;
    return segments.join('/');
  }

  private fontMimeType(relativePath: string): string {
    const extension = path.posix.extname(relativePath).toLowerCase();
    if (extension === '.woff2') return 'font/woff2';
    if (extension === '.woff') return 'font/woff';
    if (extension === '.ttf') return 'font/ttf';
    if (extension === '.otf') return 'font/otf';
    return 'application/octet-stream';
  }

  private imageMimeType(relativePath: string): string | null {
    const extension = path.posix.extname(relativePath).toLowerCase();
    if (extension === '.svg') return 'image/svg+xml';
    if (extension === '.png') return 'image/png';
    if (extension === '.jpg' || extension === '.jpeg') return 'image/jpeg';
    if (extension === '.webp') return 'image/webp';
    if (extension === '.gif') return 'image/gif';
    return null;
  }

  private fallbackIcon(label?: string): ResolvedIcon {
    return { type: 'fallback', label: label ?? 'File' };
  }

  private isSafeImageDataUri(value: string): boolean {
    return AppearanceInstalledAssetHydratorAdapter.IMAGE_DATA_URI_PATTERN.test(value.trim());
  }
}
