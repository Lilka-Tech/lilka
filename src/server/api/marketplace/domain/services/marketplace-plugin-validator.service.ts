import { assertMarketplaceZipSafe } from './marketplace-zip-safety';
import { BadRequestException, Injectable } from '@nestjs/common';
import { loadJsZip } from '@/server/shared/helpers/jszip-runtime.helper';
import type { MarketplacePluginMetadata } from '../entities/marketplace.entities';

const MAX_FILES = 5_000;
const MAX_EXTRACTED_BYTES = 64 * 1024 * 1024;

@Injectable()
export class MarketplacePluginValidatorService {
  async validate(bytes: Uint8Array, declared: MarketplacePluginMetadata): Promise<MarketplacePluginMetadata> {
    if (!declared.redistributionAttested) throw new BadRequestException('Plugin redistribution rights must be attested');
    await assertMarketplaceZipSafe(bytes, { files: MAX_FILES, extractedBytes: MAX_EXTRACTED_BYTES });
    const JSZip = await loadJsZip();
    const zip = await JSZip.loadAsync(bytes, { checkCRC32: true });
    const entries = Object.values(zip.files);
    if (entries.length > MAX_FILES) throw new BadRequestException(`Plugin exceeds ${MAX_FILES} files`);
    let extracted = 0;
    for (const entry of entries) {
      const normalized = entry.name.replaceAll('\\', '/');
      if (normalized.startsWith('/') || normalized.startsWith('../') || normalized.includes('/../'))
        throw new BadRequestException(`Plugin path escapes archive root: ${entry.name}`);
      if (entry.dir) continue;
      const content = await entry.async('uint8array');
      extracted += content.byteLength;
      if (extracted > MAX_EXTRACTED_BYTES) throw new BadRequestException('Plugin extracted content exceeds 64 MiB');
    }
    const manifestPath = declared.format === 'codex' ? '.codex-plugin/plugin.json' : '.claude-plugin/plugin.json';
    const manifestEntry = zip.file(manifestPath) ?? entries.find((entry) => entry.name.endsWith(`/${manifestPath}`));
    if (!manifestEntry) throw new BadRequestException(`Plugin ${declared.format} manifest is missing`);
    const manifest = JSON.parse(await manifestEntry.async('text')) as Record<string, unknown>;
    if (typeof manifest.name !== 'string' || !manifest.name.trim()) throw new BadRequestException('Plugin manifest name is required');
    if (manifest.version !== undefined && manifest.version !== declared.nativeVersion)
      throw new BadRequestException('Declared plugin version does not match the native manifest');
    return {
      ...declared,
      reportVersion: 1,
      compatibilityReport: { ...declared.compatibilityReport, validated: true, manifestPath, fileCount: entries.length, extractedBytes: extracted },
    };
  }
}
