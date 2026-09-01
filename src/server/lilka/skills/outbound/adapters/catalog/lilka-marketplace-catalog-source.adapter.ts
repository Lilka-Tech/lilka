import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { z } from 'zod';
import type { SkillCatalogSearchOptions, SkillCatalogSourceContract } from '../../../domain/contracts/skill-catalog-source.contract';
import { RemoteSkillImportService } from '../../../domain/services/remote-skill-import.service';
import { SkillCatalogRefService } from '../../../domain/services/skill-catalog-ref.service';
import type { SkillCatalogResult } from '../../../domain/types/skill-catalog.types';
import { LilkaMarketplaceMetadataVerifier } from './lilka-marketplace-metadata.verifier';

const EntrySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().default(''),
  repository: z.string().regex(/^Lilka-Tech\/lilka-marketplace$/),
  path: z.string().regex(/^packages\/free\/[A-Za-z0-9._/-]+$/),
  commit: z.string().regex(/^[a-f0-9]{40}$/),
  digest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  version: z.string().min(1),
  downloads: z.number().int().nonnegative().optional(),
});
const IndexSchema = z.object({
  schemaVersion: z.literal(1),
  generatedAt: z.string().datetime(),
  commit: z.string().regex(/^[a-f0-9]{40}$/),
  entries: z.array(EntrySchema),
});
type Entry = z.infer<typeof EntrySchema>;

@Injectable()
export class LilkaMarketplaceCatalogSourceAdapter implements SkillCatalogSourceContract {
  readonly source = 'lilka-marketplace' as const;
  private readonly indexUrl =
    process.env.LILKA_MARKETPLACE_INDEX_URL ?? 'https://raw.githubusercontent.com/Lilka-Tech/lilka-marketplace/main/catalog/skills.json';
  private readonly cachePath = path.join(os.homedir(), '.lilka', 'marketplace-cache', 'skills.json');

  constructor(
    @InjectPinoLogger(LilkaMarketplaceCatalogSourceAdapter.name) private readonly logger: PinoLogger,
    private readonly importer: RemoteSkillImportService,
    private readonly metadata: LilkaMarketplaceMetadataVerifier,
  ) {}

  async search(options: SkillCatalogSearchOptions): Promise<SkillCatalogResult[]> {
    const entries = await this.loadIndex();
    const query = options.query.trim().toLowerCase();
    return entries
      .filter((entry) => !query || `${entry.name} ${entry.description}`.toLowerCase().includes(query))
      .slice(0, options.limit)
      .map((entry) => ({
        ref: SkillCatalogRefService.build(this.source, `${entry.id}@${entry.version}`),
        name: entry.name,
        description: entry.description,
        source: this.source,
        installed: false,
        usageCount: entry.downloads,
        url: `https://github.com/${entry.repository}/tree/${entry.commit}/${entry.path}`,
      }));
  }

  async install(ref: string): Promise<{ skillId: string | null }> {
    const parsed = SkillCatalogRefService.parse(ref);
    const entry = (await this.loadIndex()).find((candidate) => `${candidate.id}@${candidate.version}` === parsed.id);
    if (!entry) throw new Error(`Marketplace skill not found: ${parsed.id}`);
    const result = await this.importer.importFromGitHub({
      repo: entry.repository,
      commit: entry.commit,
      directory: entry.path,
      skillName: path.basename(entry.path),
      displayName: entry.name,
      description: entry.description,
    });
    return { skillId: result.skillId };
  }

  private async loadIndex(): Promise<Entry[]> {
    await fs.promises.mkdir(path.dirname(this.cachePath), { recursive: true });
    const cached = await this.readCache();
    try {
      const response = await fetch(this.indexUrl, { headers: cached?.etag ? { 'if-none-match': cached.etag } : undefined });
      if (response.status === 304 && cached) return cached.entries;
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const body = await response.text();
      if (body.length > 2 * 1024 * 1024) throw new Error('catalog exceeds 2 MiB');
      const index = IndexSchema.parse(JSON.parse(body));
      const metadataVersion = await this.metadata.verifyCatalog(this.indexUrl, body, cached?.metadataVersion ?? 0);
      const envelope = {
        etag: response.headers.get('etag') ?? undefined,
        sha256: createHash('sha256').update(body).digest('hex'),
        commit: index.commit,
        metadataVersion,
        entries: index.entries,
      };
      if (cached && cached.commit === index.commit && cached.sha256 !== envelope.sha256) throw new Error('catalog content changed without a new commit');
      const temporary = `${this.cachePath}.${process.pid}.tmp`;
      await fs.promises.writeFile(temporary, JSON.stringify(envelope), { mode: 0o600 });
      await fs.promises.rename(temporary, this.cachePath);
      return index.entries;
    } catch (error) {
      if (cached) {
        this.logger.warn(`Marketplace index refresh failed; using last valid index: ${error instanceof Error ? error.message : String(error)}`);
        return cached.entries;
      }
      this.logger.warn(`Marketplace index unavailable: ${error instanceof Error ? error.message : String(error)}`);
      return [];
    }
  }

  private async readCache(): Promise<{ etag?: string; sha256: string; commit: string; metadataVersion: number; entries: Entry[] } | null> {
    try {
      const value = JSON.parse(await fs.promises.readFile(this.cachePath, 'utf8'));
      return z
        .object({
          etag: z.string().optional(),
          sha256: z.string().length(64),
          commit: z.string().length(40),
          metadataVersion: z.number().int().nonnegative().default(0),
          entries: z.array(EntrySchema),
        })
        .parse(value);
    } catch {
      return null;
    }
  }
}
