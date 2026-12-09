import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { z } from 'zod';
import { collectHookBundleDownload } from '@/server/lilka/marketplace-catalog/domain/hook-bundle-download';
import {
  type BrowseMarketplaceCatalogInput,
  type DownloadMarketplacePackageInput,
  type MarketplaceCatalogEntry,
  MarketplaceCatalogEntrySchema,
  MarketplaceCatalogSchema,
  type ResolvedMarketplaceCatalogEntry,
  resolveMarketplaceCatalogEntry,
} from '@/server/lilka/marketplace-catalog/domain/marketplace-catalog.schema';
import { NativePluginService } from '@/server/lilka/plugins/application/services/native-plugin.service';
import { ExternalPluginSourceService } from '@/server/lilka/plugins/domain/services/external-plugin-source.service';
import { LilkaMarketplaceMetadataVerifier } from '@/server/lilka/skills/outbound/adapters/catalog/lilka-marketplace-metadata.verifier';
import { resolveLilkaDataDirectory } from '@/server/shared/helpers/lilka-data-directory';
import { resolveMarketplaceCatalogSource } from '@/server/shared/marketplace/marketplace-catalog-source';
import { MARKETPLACE_CATALOG_INDEX_URL } from '@/server/shared/marketplace/marketplace-repository.constants';
import { canonicalToolArtifactValue } from '@/server/shared/schemas/custom-tool.schema';
import { resolveMarketplaceCatalogRevision } from '../../skills/outbound/adapters/catalog/marketplace-catalog-revision';

const CacheSchema = z.object({
  etag: z.string().optional(),
  sha256: z.string().length(64),
  commit: z.string().length(40),
  metadataVersion: z.number().int().nonnegative(),
  entries: MarketplaceCatalogEntrySchema.array(),
});

@Injectable()
export class MarketplaceCatalogService {
  private readonly cachePath = path.join(resolveLilkaDataDirectory(), 'marketplace-cache', 'index.json');

  constructor(
    @InjectPinoLogger(MarketplaceCatalogService.name) private readonly logger: PinoLogger,
    private readonly metadata: LilkaMarketplaceMetadataVerifier,
    private readonly plugins: NativePluginService,
    private readonly gitSource: ExternalPluginSourceService,
  ) {}

  async browse(input: BrowseMarketplaceCatalogInput): Promise<MarketplaceCatalogEntry[]> {
    const query = input.query.trim().toLowerCase();
    const types = input.types ? new Set(input.types) : null;
    return (await this.loadCatalog())
      .filter(
        (entry) => (!types || types.has(entry.type)) && (!query || `${entry.name} ${entry.description} ${entry.tags.join(' ')}`.toLowerCase().includes(query)),
      )
      .slice(0, input.limit);
  }

  async download(input: DownloadMarketplacePackageInput): Promise<{
    entry: MarketplaceCatalogEntry;
    packageJson: Record<string, unknown>;
  }> {
    const rawEntry = (await this.loadCatalog()).find((candidate) => candidate.id === input.id && candidate.version === input.version);
    if (!rawEntry) throw new Error(`Marketplace package not found: ${input.id}@${input.version}`);
    const entry = resolveMarketplaceCatalogEntry(rawEntry);
    if (entry.type === 'plugin') {
      const manifest = await this.fetchPluginManifest(entry);
      return { entry: rawEntry, packageJson: manifest };
    }
    const packageJson = await this.fetchPackageJson(entry);
    const digestInput = entry.type === 'tool' || entry.type === 'toolPack' ? canonicalToolArtifactValue(packageJson) : packageJson;
    const digest = `sha256:${createHash('sha256').update(JSON.stringify(digestInput)).digest('hex')}`;
    if (digest !== entry.digest) throw new Error(`Marketplace package digest mismatch: ${entry.id}@${entry.version}`);
    const packageVersion = packageJson.version ?? packageJson.semver;
    if (packageJson.type !== entry.type || packageVersion !== entry.version) {
      throw new Error(`Marketplace package identity mismatch: ${entry.id}@${entry.version}`);
    }
    // Hook bundles ship their hooks as files, not as inline YAML: resolve them
    // from the same commit so the client can install the whole bundle.
    if (entry.type === 'hook') {
      const bundle = await collectHookBundleDownload({ packageJson, readFile: (relative) => this.fetchRawText(entry, relative) });
      if (bundle) return { entry: rawEntry, packageJson: { ...packageJson, ...bundle } };
    }
    return { entry: rawEntry, packageJson };
  }

  async installGitPlugin(
    input: DownloadMarketplacePackageInput & {
      scope: 'personal' | 'project';
      projectId?: string | null;
    },
  ) {
    const rawEntry = (await this.loadCatalog()).find(
      (candidate) => candidate.id === input.id && candidate.version === input.version && candidate.type === 'plugin',
    );
    if (!rawEntry) throw new Error(`Marketplace plugin not found: ${input.id}@${input.version}`);
    const entry = resolveMarketplaceCatalogEntry(rawEntry);
    if (entry.archivePath && entry.archiveDigest && entry.pluginFormat) {
      return this.installLegacyArchivedPlugin(entry, input);
    }
    if (!entry.pluginFormat) throw new Error(`Marketplace plugin format is missing: ${entry.id}@${entry.version}`);
    const [owner, repoName] = entry.repository.split('/');
    const checkout = await this.gitSource.checkout({
      owner: owner ?? '',
      repo: repoName ?? '',
      ref: entry.commit,
      subpath: entry.path || undefined,
    });
    try {
      return await this.plugins.import(checkout.root, input.scope, input.projectId, entry.pluginFormat, `marketplace:${entry.id}@${entry.version}`, {
        digest: entry.digest,
        version: entry.version,
      });
    } finally {
      await checkout.cleanup();
    }
  }

  private async installLegacyArchivedPlugin(entry: ResolvedMarketplaceCatalogEntry, input: { scope: 'personal' | 'project'; projectId?: string | null }) {
    if (!entry.archivePath || !entry.archiveDigest || !entry.pluginFormat) throw new Error(`Marketplace plugin archive metadata is incomplete: ${entry.id}`);
    const response = await fetch(`https://raw.githubusercontent.com/${entry.repository}/${entry.commit}/${entry.archivePath}`, {
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`Marketplace plugin download failed: HTTP ${response.status}`);
    const declaredSize = Number(response.headers.get('content-length') ?? 0);
    if (declaredSize > 64 * 1024 * 1024) throw new Error('Marketplace plugin exceeds 64 MiB');
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.byteLength > 64 * 1024 * 1024) throw new Error('Marketplace plugin exceeds 64 MiB');
    const digest = `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
    if (digest !== entry.archiveDigest) throw new Error(`Marketplace plugin digest mismatch: ${entry.id}@${entry.version}`);
    const temporary = await mkdtemp(path.join(os.tmpdir(), 'lilka-market-plugin-'));
    const archive = path.join(temporary, 'plugin.zip');
    try {
      await writeFile(archive, bytes, { flag: 'wx', mode: 0o600 });
      const imported = await this.plugins.import(archive, input.scope, input.projectId, entry.pluginFormat, `marketplace:${entry.id}@${entry.version}`, {
        digest: entry.digest,
        version: entry.version,
      });
      return imported;
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  }

  private packageRelativePath(entry: ResolvedMarketplaceCatalogEntry, fileName: string): string {
    if (!entry.path) return fileName;
    if (entry.path.endsWith(fileName)) return entry.path;
    return `${entry.path}/${fileName}`;
  }

  private async fetchPackageJson(entry: ResolvedMarketplaceCatalogEntry): Promise<Record<string, unknown>> {
    return z.record(z.string(), z.unknown()).parse(JSON.parse(await this.fetchRawText(entry, 'package.json')));
  }

  /** Bounded raw read of one package file at the resolved commit. */
  private async fetchRawText(entry: ResolvedMarketplaceCatalogEntry, relativePath: string): Promise<string> {
    const url = `https://raw.githubusercontent.com/${entry.repository}/${entry.commit}/${this.packageRelativePath(entry, relativePath)}`;
    const response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new Error(`Marketplace package download failed: HTTP ${response.status}`);
    const body = await response.text();
    if (body.length > 2 * 1024 * 1024) throw new Error('Marketplace package exceeds 2 MiB');
    return body;
  }

  private async fetchPluginManifest(entry: ResolvedMarketplaceCatalogEntry): Promise<Record<string, unknown>> {
    if (entry.archivePath) {
      return { type: 'plugin', version: entry.version, name: entry.name, description: entry.description, format: entry.pluginFormat };
    }
    const checkout = await this.gitSource.checkout({
      owner: entry.repository.split('/')[0] ?? '',
      repo: entry.repository.split('/')[1] ?? '',
      ref: entry.commit,
      subpath: entry.path || undefined,
    });
    try {
      const manifestName = entry.pluginFormat === 'codex' ? '.codex-plugin/plugin.json' : '.claude-plugin/plugin.json';
      const manifestPath = path.join(checkout.root, manifestName);
      const body = await fs.promises.readFile(manifestPath, 'utf8');
      return z.record(z.string(), z.unknown()).parse(JSON.parse(body));
    } finally {
      await checkout.cleanup();
    }
  }

  private refreshPromise: Promise<MarketplaceCatalogEntry[]> | null = null;

  private loadCatalog(): Promise<MarketplaceCatalogEntry[]> {
    if (this.refreshPromise) return this.refreshPromise;
    const pending = this.refreshCatalog().finally(() => {
      if (this.refreshPromise === pending) this.refreshPromise = null;
    });
    this.refreshPromise = pending;
    return pending;
  }

  private async refreshCatalog(): Promise<MarketplaceCatalogEntry[]> {
    const { url: indexUrl, localRoot } = await resolveMarketplaceCatalogSource(MARKETPLACE_CATALOG_INDEX_URL, 'catalog');
    // Development reads the catalog from this repository: the checkout is the
    // source of truth and its metadata is not re-signed on every local edit.
    if (localRoot) {
      const body = await fs.promises.readFile(path.join(localRoot, 'catalog', 'index.json'), 'utf8');
      return MarketplaceCatalogSchema.parse(JSON.parse(body)).entries;
    }
    await fs.promises.mkdir(path.dirname(this.cachePath), { recursive: true });
    const cached = await this.readCache();
    try {
      const resolvedUrl = await resolveMarketplaceCatalogRevision(indexUrl);
      const response = await fetch(resolvedUrl, {
        signal: AbortSignal.timeout(15_000),
        headers: resolvedUrl === indexUrl && cached?.etag ? { 'if-none-match': cached.etag } : undefined,
      });
      if (response.status === 304 && cached) return cached.entries;
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const body = await response.text();
      if (body.length > 2 * 1024 * 1024) throw new Error('Marketplace catalog exceeds 2 MiB');
      const catalog = MarketplaceCatalogSchema.parse(JSON.parse(body));
      const metadataVersion = await this.metadata.verifyCatalog(resolvedUrl, body, cached?.metadataVersion ?? 0);
      const envelope = {
        etag: response.headers.get('etag') ?? undefined,
        sha256: createHash('sha256').update(body).digest('hex'),
        commit: catalog.commit,
        metadataVersion,
        entries: catalog.entries,
      };
      if (cached && cached.commit === catalog.commit && cached.sha256 !== envelope.sha256) throw new Error('Marketplace catalog changed without a new commit');
      const temporary = `${this.cachePath}.${process.pid}.${randomUUID()}.tmp`;
      try {
        await fs.promises.writeFile(temporary, JSON.stringify(envelope), { mode: 0o600, flag: 'wx' });
        await fs.promises.rename(temporary, this.cachePath);
      } finally {
        await fs.promises.rm(temporary, { force: true });
      }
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
