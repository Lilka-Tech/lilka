import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { z } from 'zod';
import { LilkaMarketplaceMetadataVerifier } from '../../skills/outbound/adapters/catalog/lilka-marketplace-metadata.verifier';
import {
  type BrowseMarketplaceCatalogInput,
  type DownloadMarketplacePackageInput,
  MarketplaceCatalogSchema,
  type MarketplaceCatalogEntry,
} from './marketplace-catalog.schema';

const CacheSchema = z.object({
  etag: z.string().optional(),
  sha256: z.string().length(64),
  commit: z.string().length(40),
  metadataVersion: z.number().int().nonnegative(),
  entries: MarketplaceCatalogSchema.shape.entries,
});

@Injectable()
export class MarketplaceCatalogService {
  private readonly indexUrl =
    process.env.LILKA_MARKETPLACE_CATALOG_URL ?? 'https://raw.githubusercontent.com/Lilka-Tech/lilka-marketplace/main/catalog/index.json';
  private readonly cachePath = path.join(os.homedir(), '.lilka', 'marketplace-cache', 'index.json');

  constructor(
    @InjectPinoLogger(MarketplaceCatalogService.name) private readonly logger: PinoLogger,
    private readonly metadata: LilkaMarketplaceMetadataVerifier,
  ) {}

  async browse(input: BrowseMarketplaceCatalogInput): Promise<MarketplaceCatalogEntry[]> {
    const query = input.query.trim().toLowerCase();
    const types = input.types ? new Set(input.types) : null;
    return (await this.loadCatalog())
      .filter((entry) => (!types || types.has(entry.type)) && (!query || `${entry.name} ${entry.description} ${entry.tags.join(' ')}`.toLowerCase().includes(query)))
      .slice(0, input.limit);
  }

  async download(input: DownloadMarketplacePackageInput): Promise<{ entry: MarketplaceCatalogEntry; packageJson: Record<string, unknown> }> {
    const entry = (await this.loadCatalog()).find((candidate) => candidate.id === input.id && candidate.version === input.version);
    if (!entry) throw new Error(`Marketplace package not found: ${input.id}@${input.version}`);
    const url = `https://raw.githubusercontent.com/${entry.repository}/${entry.commit}/${entry.path}/package.json`;
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Marketplace package download failed: HTTP ${response.status}`);
    const body = await response.text();
    if (body.length > 2 * 1024 * 1024) throw new Error('Marketplace package exceeds 2 MiB');
    const packageJson = z.record(z.string(), z.unknown()).parse(JSON.parse(body));
    const digest = `sha256:${createHash('sha256').update(JSON.stringify(packageJson)).digest('hex')}`;
    if (digest !== entry.digest) throw new Error(`Marketplace package digest mismatch: ${entry.id}@${entry.version}`);
    const packageVersion = packageJson.version ?? packageJson.semver;
    if (packageJson.type !== entry.type || packageVersion !== entry.version) {
      throw new Error(`Marketplace package identity mismatch: ${entry.id}@${entry.version}`);
    }
    return { entry, packageJson };
  }

  private async loadCatalog(): Promise<MarketplaceCatalogEntry[]> {
    await fs.promises.mkdir(path.dirname(this.cachePath), { recursive: true });
    const cached = await this.readCache();
    try {
      const response = await fetch(this.indexUrl, { headers: cached?.etag ? { 'if-none-match': cached.etag } : undefined });
      if (response.status === 304 && cached) return cached.entries;
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const body = await response.text();
      if (body.length > 2 * 1024 * 1024) throw new Error('Marketplace catalog exceeds 2 MiB');
      const catalog = MarketplaceCatalogSchema.parse(JSON.parse(body));
      const metadataVersion = await this.metadata.verifyCatalog(this.indexUrl, body, cached?.metadataVersion ?? 0);
      const envelope = {
        etag: response.headers.get('etag') ?? undefined,
        sha256: createHash('sha256').update(body).digest('hex'),
        commit: catalog.commit,
        metadataVersion,
        entries: catalog.entries,
      };
      if (cached && cached.commit === catalog.commit && cached.sha256 !== envelope.sha256) throw new Error('Marketplace catalog changed without a new commit');
      const temporary = `${this.cachePath}.${process.pid}.tmp`;
      await fs.promises.writeFile(temporary, JSON.stringify(envelope), { mode: 0o600 });
      await fs.promises.rename(temporary, this.cachePath);
      return catalog.entries;
    } catch (error) {
      if (cached) {
        this.logger.warn(`Marketplace refresh failed; using last valid catalog: ${error instanceof Error ? error.message : String(error)}`);
        return cached.entries;
      }
      throw error;
    }
  }

  private async readCache(): Promise<z.infer<typeof CacheSchema> | null> {
    try {
      return CacheSchema.parse(JSON.parse(await fs.promises.readFile(this.cachePath, 'utf8')));
    } catch {
      return null;
    }
  }
}
