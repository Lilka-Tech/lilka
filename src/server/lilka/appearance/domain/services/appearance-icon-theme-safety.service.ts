import { Buffer } from 'node:buffer';
import { BadRequestException, Injectable } from '@nestjs/common';
import type { IconThemeManifest } from '@/server/shared/schemas/appearance-schemas';

@Injectable()
export class AppearanceIconThemeSafetyService {
  private static readonly SVG_UNSAFE_PATTERN = /<script\b|[\s<]on[a-z]+\s*=|<foreignObject\b|url\s*\(\s*["']?(?:https?:|file:|data:|\/\/)/i;
  private static readonly SVG_HREF_PATTERN = /(?:xlink:)?href\s*=\s*["']([^"']+)["']/gi;
  private static readonly SVG_DATA_URI_PATTERN = /^data:image\/svg\+xml;base64,[a-z0-9+/=\s]+$/i;
  private static readonly IMAGE_DATA_URI_PATTERN = /^data:image\/(?:svg\+xml|png|jpe?g|webp|gif);base64,[a-z0-9+/=\s]+$/i;

  assertSafeInlineIconThemeDefinition(definition: IconThemeManifest['definition'] | undefined): void {
    if (!definition) return;
    for (const icon of Object.values(definition.iconDefinitions)) {
      if (icon.iconPath?.startsWith('data:')) this.assertSafeInlineImageDataUri(icon.iconPath);
    }
  }

  private assertSafeInlineImageDataUri(value: string): void {
    if (!this.isSafeImageDataUri(value)) throw new BadRequestException('Icon theme rejected: inline icon must be a base64 image data URI');
    const encoded = value.replace(/^data:image\/(?:svg\+xml|png|jpe?g|webp|gif);base64,/i, '');
    const bytes = Buffer.byteLength(encoded.replace(/\s/g, ''), 'base64');
    if (bytes > 256_000) throw new BadRequestException('Icon theme rejected: inline icon is too large');
    if (!this.isSafeSvgDataUri(value)) return;
    const raw = Buffer.from(value.replace(/^data:image\/svg\+xml;base64,/i, ''), 'base64').toString('utf8');
    if (raw.length > 32_000) throw new BadRequestException('Icon theme rejected: inline SVG icon is too large');
    for (const match of raw.matchAll(AppearanceIconThemeSafetyService.SVG_HREF_PATTERN)) {
      const href = match[1].trim();
      if (!href.startsWith('#')) throw new BadRequestException('Icon theme rejected: inline SVG contains unsafe href');
    }
    if (AppearanceIconThemeSafetyService.SVG_UNSAFE_PATTERN.test(raw)) throw new BadRequestException('Icon theme rejected: inline SVG contains unsafe content');
  }

  private isSafeSvgDataUri(value: string): boolean {
    return AppearanceIconThemeSafetyService.SVG_DATA_URI_PATTERN.test(value.trim());
  }

  private isSafeImageDataUri(value: string): boolean {
    return AppearanceIconThemeSafetyService.IMAGE_DATA_URI_PATTERN.test(value.trim());
  }
}
