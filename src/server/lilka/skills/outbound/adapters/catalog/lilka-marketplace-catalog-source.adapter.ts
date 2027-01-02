import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { z } from 'zod';
import { MarketplaceCatalogEntrySchema, resolveMarketplaceCatalogEntry } from '@/server/lilka/marketplace-catalog/domain/marketplace-catalog.schema';
import { resolveLilkaDataDirectory } from '@/server/shared/helpers/lilka-data-directory';
import { resolveMarketplaceCatalogSource } from '@/server/shared/marketplace/marketplace-catalog-source';
import { MARKETPLACE_SKILLS_INDEX_URL } from '@/server/shared/marketplace/marketplace-repository.constants';
import type { SkillCatalogSearchOptions, SkillCatalogSourceContract } from '../../../domain/contracts/skill-catalog-source.contract';
import { RemoteSkillImportService } from '../../../domain/services/remote-skill-import.service';
import { SkillCatalogRefService } from '../../../domain/services/skill-catalog-ref.service';
import type { SkillCatalogResult } from '../../../domain/types/skill-catalog.types';
import { LilkaMarketplaceMetadataVerifier } from './lilka-marketplace-metadata.verifier';
import { resolveMarketplaceCatalogRevision } from './marketplace-catalog-revision';

const EntryV1Schema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().default(''),
  repository: z.string().min(1),
  path: z.string().min(1),
  commit: z.string().min(1),
  digest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  version: z.string().min(1),
  downloads: z.number().int().nonnegative().optional(),
});
const IndexV1Schema = z.object({
  schemaVersion: z.literal(1),
  generatedAt: z.string().datetime(),
  commit: z.string().regex(/^[a-f0-9]{40}$/),
  entries: z.array(EntryV1Schema),
});
const IndexV2Schema = z.object({
  schemaVersion: z.literal(2),
  generatedAt: z.string().datetime(),
  commit: z.string().regex(/^[a-f0-9]{40}$/),
  entries: z.array(MarketplaceCatalogEntrySchema),
});
const IndexSchema = z.union([IndexV1Schema, IndexV2Schema]);
const CachedIndexSchema = z.object({
  etag: z.string().optional(),
  sha256: z.string().length(64),
  commit: z.string().length(40),
  metadataVersion: z.number().int().nonnegative().default(0),
  entries: z.array(EntryV1Schema),
});
type EntryV1 = z.infer<typeof EntryV1Schema>;
type CachedSkillsIndex = z.infer<typeof CachedIndexSchema>;

@Injectable()
export class LilkaMarketplaceCatalogSourceAdapter implements SkillCatalogSourceContract {
  readonly source = 'lilka-marketplace' as const;
  private readonly cachePath = path.join(resolveLilkaDataDirectory(), 'marketplace-cache', 'skills.json');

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
      source: { catalogId: entry.id, version: entry.version, digest: entry.digest },
      repo: entry.repository,
      commit: entry.commit,
      directory: entry.path,
      skillName: path.basename(entry.path),
      displayName: entry.name,
      description: entry.description,
    });
    return { skillId: result.skillId };
  }

  private normalizeEntry(entry: z.infer<typeof MarketplaceCatalogEntrySchema>): EntryV1 & { downloads?: number } {
    if ('source' in entry) {
      const resolved = resolveMarketplaceCatalogEntry(entry);
      return {
        id: resolved.id,
        name: resolved.name,
        description: resolved.description,
        repository: resolved.repository,
        path: resolved.path || '.',
        commit: /^[a-f0-9]{40}$/i.test(resolved.commit) ? resolved.commit.toLowerCase() : resolved.commit,
        digest: resolved.digest,
        version: resolved.version,
        downloads: resolved.downloads,
      };
    }
    return entry;
  }

  private async readLocalSkillsIndex(root: string): Promise<Array<EntryV1 & { downloads?: number }>> {
    const body = await fs.promises.readFile(path.join(root, 'catalog', 'skills.json'), 'utf8');
    const index = IndexSchema.parse(JSON.parse(body));
    return index.entries.map((entry) => this.normalizeEntry(entry));
  }

  private recoverIndexFailure(
    error: unknown,
    cached: { entries: Array<EntryV1 & { downloads?: number }> } | null,
    bundledRoot: string | null,
  ): Promise<Array<EntryV1 & { downloads?: number }>> {
    const reason = error instanceof Error ? error.message : String(error);
    if (cached) {
      this.logger.warn(`Marketplace index refresh failed; using last valid index: ${reason}`);
      return Promise.resolve(cached.entries);
    }
    if (bundledRoot) {
      this.logger.warn(`Marketplace index refresh failed; using bundled official skills catalog: ${reason}`);
      return this.readLocalSkillsIndex(bundledRoot).catch(() => []);
    }
    this.logger.warn(`Marketplace index unavailable: ${reason}`);
    return Promise.resolve([]);
  }

  private buildFetchHeaders(resolvedUrl: string, indexUrl: string, cached: CachedSkillsIndex | null): Record<string, string> | undefined {
    if (resolvedUrl === indexUrl && cached?.etag) {
      return { 'if-none-match': cached.etag };
    }
    return undefined;
  }

  private async readResponseBody(response: Response): Promise<string> {
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const body = await response.text();
    if (body.length > 2 * 1024 * 1024) throw new Error('catalog exceeds 2 MiB');
    return body;
  }

  private assertConsistentCommit(cached: CachedSkillsIndex | null, commit: string, sha256: string): void {
    if (cached && cached.commit === commit && cached.sha256 !== sha256) {
      throw new Error('catalog content changed without a new commit');
    }
  }

  private async persistIndexCache(envelope: CachedSkillsIndex): Promise<void> {
    const temporary = `${this.cachePath}.${process.pid}.tmp`;
    await fs.promises.writeFile(temporary, JSON.stringify(envelope), { mode: 0o600 });
    await fs.promises.rename(temporary, this.cachePath);
  }

  private async fetchRemoteIndex(indexUrl: string, cached: CachedSkillsIndex | null): Promise<Array<EntryV1 & { downloads?: number }>> {
    const resolvedUrl = await resolveMarketplaceCatalogRevision(indexUrl);
    const response = await fetch(resolvedUrl, {
      signal: AbortSignal.timeout(15_000),
      headers: this.buildFetchHeaders(resolvedUrl, indexUrl, cached),
    });
    if (response.status === 304 && cached) return cached.entries;
    const body = await this.readResponseBody(response);
    const index = IndexSchema.parse(JSON.parse(body));
    const metadataVersion = await this.metadata.verifyCatalog(resolvedUrl, body, cached?.metadataVersion ?? 0);
    const envelope: CachedSkillsIndex = {
      etag: response.headers.get('etag') ?? undefined,
      sha256: createHash('sha256').update(body).digest('hex'),
      commit: index.commit,
      metadataVersion,
      entries: index.entries.map((entry) => this.normalizeEntry(entry)),
    };
    this.assertConsistentCommit(cached, index.commit, envelope.sha256);
    await this.persistIndexCache(envelope);
    return envelope.entries;
  }

  private async loadIndex(): Promise<Array<EntryV1 & { downloads?: number }>> {
    const { url: indexUrl, localRoot, bundledRoot } = await resolveMarketplaceCatalogSource(MARKETPLACE_SKILLS_INDEX_URL, 'skills');
    // Development reads the catalog from this repository instead of the branch.
    if (localRoot) return this.readLocalSkillsIndex(localRoot);

    await fs.promises.mkdir(path.dirname(this.cachePath), { recursive: true });
    const cached = await this.readCache();
    try {
      return await this.fetchRemoteIndex(indexUrl, cached);
    } catch (error) {
      return this.recoverIndexFailure(error, cached, bundledRoot);
    }
  }

  private async readCache(): Promise<CachedSkillsIndex | null> {
    try {
      const value = JSON.parse(await fs.promises.readFile(this.cachePath, 'utf8'));
      return CachedIndexSchema.parse(value);
    } catch {
      return null;
    }
  }
}
