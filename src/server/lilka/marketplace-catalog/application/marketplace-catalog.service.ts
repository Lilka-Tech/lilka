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

const LOCAL_IN_REPO_REF = '0'.repeat(40);

const CacheSchema = z.object({
  etag: z.string().optional(),
  sha256: z.string().length(64),
  commit: z.string().length(40),
  metadataVersion: z.number().int().nonnegative(),
  entries: MarketplaceCatalogEntrySchema.array(),
});

function normalizeCatalogEntryRecord(raw: unknown, allowInRepoRef: boolean): unknown {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
  const record = raw as Record<string, unknown>;
  const next: Record<string, unknown> = record.type === 'agency' ? { ...record, type: 'line' } : { ...record };
  if (allowInRepoRef && next.source && typeof next.source === 'object' && !Array.isArray(next.source)) {
    const source = next.source as Record<string, unknown>;
    if (source.ref === 'in-repo') next.source = { ...source, ref: LOCAL_IN_REPO_REF };
  }
  return next;
}

function normalizeCatalogPayload(raw: unknown, allowInRepoRef: boolean): unknown {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
  const record = raw as Record<string, unknown>;
  if (!Array.isArray(record.entries)) return record;
  return {
    ...record,
    entries: record.entries.map((entry) => normalizeCatalogEntryRecord(entry, allowInRepoRef)),
  };
}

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
    const packageType = packageJson.type === 'agency' ? 'line' : packageJson.type;
    if (packageType !== entry.type || packageVersion !== entry.version) {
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

  private lastRemoteCommit: string | null = null;

  private async readLocalText(root: string, relativePath: string): Promise<string | null> {
    const target = this.resolveLocalPackagePath(root, relativePath);
    if (!target || !fs.existsSync(target)) return null;
    const body = await fs.promises.readFile(target, 'utf8');
    if (body.length > 2 * 1024 * 1024) throw new Error('Marketplace package exceeds 2 MiB');
    return body;
  }

  private async fetchRemoteRawText(repository: string, commit: string, pkgPath: string): Promise<string> {
    const url = `https://raw.githubusercontent.com/${repository}/${commit}/${pkgPath}`;
    const response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new Error(`Marketplace package download failed: HTTP ${response.status}`);
    const body = await response.text();
    if (body.length > 2 * 1024 * 1024) throw new Error('Marketplace package exceeds 2 MiB');
    return body;
  }

  private readBundledFallback(bundledRoot: string | null, isOfficial: boolean, pkgPath: string): Promise<string | null> {
    if (!bundledRoot || !isOfficial) return Promise.resolve(null);
    return this.readLocalText(bundledRoot, pkgPath);
  }

  private async fetchRemoteOrBundled(
    entry: ResolvedMarketplaceCatalogEntry,
    pkgPath: string,
    isOfficial: boolean,
    bundledRoot: string | null,
  ): Promise<string> {
    const remoteCommit = entry.commit === LOCAL_IN_REPO_REF ? this.lastRemoteCommit : entry.commit;
    if (remoteCommit && remoteCommit !== LOCAL_IN_REPO_REF) {
      try {
        return await this.fetchRemoteRawText(entry.repository, remoteCommit, pkgPath);
      } catch (error) {
        const bundledBody = await this.readBundledFallback(bundledRoot, isOfficial, pkgPath);
        if (bundledBody !== null) return bundledBody;
        throw error;
      }
    }
    const bundledBody = await this.readBundledFallback(bundledRoot, isOfficial, pkgPath);
    if (bundledBody !== null) return bundledBody;
    throw new Error(`Marketplace package download failed: unresolved ref for ${entry.id}`);
  }

  /** Bounded raw read of one package file at the resolved commit (or local/bundled fallback). */
  private async fetchRawText(entry: ResolvedMarketplaceCatalogEntry, relativePath: string): Promise<string> {
    const { localRoot, bundledRoot } = await resolveMarketplaceCatalogSource(MARKETPLACE_CATALOG_INDEX_URL, 'catalog');
    const pkgPath = this.packageRelativePath(entry, relativePath);
    const isOfficial = entry.commit === LOCAL_IN_REPO_REF || entry.repository === 'Lilka-Tech/lilka';
    if (localRoot && isOfficial) {
      const localBody = await this.readLocalText(localRoot, pkgPath);
      if (localBody !== null) return localBody;
    }
    return this.fetchRemoteOrBundled(entry, pkgPath, isOfficial, bundledRoot);
  }

  private resolveLocalPackagePath(localRoot: string, relativePath: string): string | null {
    const normalizedRoot = path.resolve(localRoot);
    const trimmed = relativePath.replace(/^src\/assets\/marketplace\/+/, '');
    const candidate = path.resolve(normalizedRoot, trimmed);
    if (!candidate.startsWith(`${normalizedRoot}${path.sep}`)) return null;
    return candidate;
  }

  private async readLocalCatalog(localRoot: string): Promise<MarketplaceCatalogEntry[]> {
    const entriesDir = path.join(localRoot, 'catalog', 'entries');
    const dirInfo = await fs.promises.lstat(entriesDir).catch(() => null);
    if (dirInfo?.isDirectory()) {
      const names = (await fs.promises.readdir(entriesDir)).filter((name) => name.endsWith('.json')).sort();
      if (names.length > 0) {
        const entries = await Promise.all(
          names.map(async (name) => {
            const raw = JSON.parse(await fs.promises.readFile(path.join(entriesDir, name), 'utf8'));
            return MarketplaceCatalogEntrySchema.parse(normalizeCatalogEntryRecord(raw, true));
          }),
        );
        return entries.sort((left, right) => `${left.type}:${left.id}@${left.version}`.localeCompare(`${right.type}:${right.id}@${right.version}`));
      }
    }
    const body = await fs.promises.readFile(path.join(localRoot, 'catalog', 'index.json'), 'utf8');
    return MarketplaceCatalogSchema.parse(normalizeCatalogPayload(JSON.parse(body), true)).entries;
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

  private recoverRefreshFailure(error: unknown, cached: z.infer<typeof CacheSchema> | null, bundledRoot: string | null): Promise<MarketplaceCatalogEntry[]> {
    const reason = error instanceof Error ? error.message : String(error);
    if (cached) {
      this.lastRemoteCommit = cached.commit;
      this.logger.warn(`Marketplace refresh failed; using last valid catalog: ${reason}`);
      return Promise.resolve(cached.entries);
    }
    if (bundledRoot) {
      this.logger.warn(`Marketplace refresh failed; using bundled official catalog: ${reason}`);
      return this.readLocalCatalog(bundledRoot);
    }
    return Promise.reject(error);
  }

  private async persistCatalogCache(envelope: z.infer<typeof CacheSchema>): Promise<void> {
    const temporary = `${this.cachePath}.${process.pid}.${randomUUID()}.tmp`;
    try {
      await fs.promises.writeFile(temporary, JSON.stringify(envelope), { mode: 0o600, flag: 'wx' });
      await fs.promises.rename(temporary, this.cachePath);
    } finally {
      await fs.promises.rm(temporary, { force: true });
    }
  }

  private buildRefreshHeaders(resolvedUrl: string, indexUrl: string, cached: z.infer<typeof CacheSchema> | null): Record<string, string> | undefined {
    if (resolvedUrl === indexUrl && cached?.etag) {
      return { 'if-none-match': cached.etag };
    }
    return undefined;
  }

  private async readCatalogResponseBody(response: Response): Promise<string> {
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const body = await response.text();
    if (body.length > 2 * 1024 * 1024) throw new Error('Marketplace catalog exceeds 2 MiB');
    return body;
  }

  private assertConsistentCatalogCommit(cached: z.infer<typeof CacheSchema> | null, commit: string, sha256: string): void {
    if (cached && cached.commit === commit && cached.sha256 !== sha256) {
      throw new Error('Marketplace catalog changed without a new commit');
    }
  }

  private async fetchRemoteCatalog(indexUrl: string, cached: z.infer<typeof CacheSchema> | null): Promise<MarketplaceCatalogEntry[]> {
    const resolvedUrl = await resolveMarketplaceCatalogRevision(indexUrl);
    const response = await fetch(resolvedUrl, {
      signal: AbortSignal.timeout(15_000),
      headers: this.buildRefreshHeaders(resolvedUrl, indexUrl, cached),
    });
    if (response.status === 304 && cached) {
      this.lastRemoteCommit = cached.commit;
      return cached.entries;
    }
    const body = await this.readCatalogResponseBody(response);
    const catalog = MarketplaceCatalogSchema.parse(normalizeCatalogPayload(JSON.parse(body), false));
    const metadataVersion = await this.metadata.verifyCatalog(resolvedUrl, body, cached?.metadataVersion ?? 0);
    const envelope: z.infer<typeof CacheSchema> = {
      etag: response.headers.get('etag') ?? undefined,
      sha256: createHash('sha256').update(body).digest('hex'),
      commit: catalog.commit,
      metadataVersion,
      entries: catalog.entries,
    };
    this.assertConsistentCatalogCommit(cached, catalog.commit, envelope.sha256);
    await this.persistCatalogCache(envelope);
    this.lastRemoteCommit = catalog.commit;
    return catalog.entries;
  }

  private async refreshCatalog(): Promise<MarketplaceCatalogEntry[]> {
    const { url: indexUrl, localRoot, bundledRoot } = await resolveMarketplaceCatalogSource(MARKETPLACE_CATALOG_INDEX_URL, 'catalog');
    // Development reads the catalog from this repository: the checkout is the
    // source of truth and its metadata is not re-signed on every local edit.
    if (localRoot) return this.readLocalCatalog(localRoot);

    await fs.promises.mkdir(path.dirname(this.cachePath), { recursive: true });
    const cached = await this.readCache();
    try {
      return await this.fetchRemoteCatalog(indexUrl, cached);
    } catch (error) {
      return this.recoverRefreshFailure(error, cached, bundledRoot);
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
