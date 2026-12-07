import { createHash } from 'node:crypto';
import { BadRequestException, Injectable } from '@nestjs/common';
import { loadJsZip } from '@/server/shared/helpers/jszip-runtime.helper';
import { MARKETPLACE_CATALOG_PATH, MARKETPLACE_PACKAGES_PATH, MARKETPLACE_REPOSITORY } from '@/server/shared/marketplace/marketplace-repository.constants';
import { canonicalToolArtifactValue } from '@/server/shared/schemas/custom-tool.schema';
import type { MarketplacePackageSubmissionEntity } from '../entities/marketplace.entities';

@Injectable()
export class MarketplaceGitPublicationService {
  private readonly repository = process.env.LILKA_MARKETPLACE_GITHUB_REPOSITORY ?? MARKETPLACE_REPOSITORY;
  private readonly token = process.env.LILKA_MARKETPLACE_GITHUB_APP_TOKEN;

  async createProposal(_submission: MarketplacePackageSubmissionEntity, _archive: Uint8Array): Promise<string> {
    throw new BadRequestException('Free packages must be published from the app with Publish to GitHub, using your own payload repository.');
  }

  async verifyMergedPublication(submission: MarketplacePackageSubmissionEntity, commitSha: string, archive: Uint8Array): Promise<void> {
    if (!this.token) throw new BadRequestException('Marketplace GitHub App token is not configured');
    if (!/^[a-f0-9]{40}$/.test(commitSha)) throw new BadRequestException('A full Git commit SHA is required');
    if (submission.artifactType !== 'tool' && submission.artifactType !== 'toolPack')
      throw new BadRequestException('Git tool publication requires a tool artifact');
    if (createHash('sha256').update(archive).digest('hex') !== submission.declaredDigest)
      throw new BadRequestException('Stored package digest does not match the submission');
    await this.requireAncestor(commitSha, 'main');
    const slug = submission.artifactRef.replace(/[^a-zA-Z0-9._-]/g, '-').toLowerCase();
    const directory =
      submission.artifactType === 'tool' ? `${MARKETPLACE_PACKAGES_PATH}/free/tools/${slug}` : `${MARKETPLACE_PACKAGES_PATH}/free/tool-packs/${slug}`;
    const catalog = await this.getJson<{ entries: Record<string, unknown>[] }>(`${MARKETPLACE_CATALOG_PATH}/index.json`, commitSha);
    const matches = catalog.value.entries.filter((entry) => entry.id === slug && entry.version === submission.version);
    const entry = matches[0];
    if (matches.length !== 1 || !entry || entry.type !== submission.artifactType)
      throw new BadRequestException('Publication catalog does not match the submission');
    const source = entry.source as { owner?: unknown; repo?: unknown; ref?: unknown; path?: unknown } | undefined;
    if (
      !source ||
      `${source.owner}/${source.repo}` !== this.repository ||
      source.path !== directory ||
      typeof source.ref !== 'string' ||
      !/^[a-f0-9]{40}$/.test(source.ref)
    )
      throw new BadRequestException('Publication catalog does not match the submission');
    const artifactRef = source.ref;
    await this.requireAncestor(artifactRef, commitSha);
    const JSZip = await loadJsZip();
    const zip = await JSZip.loadAsync(archive, { checkCRC32: true });
    const files = Object.values(zip.files).filter((file) => !file.dir);
    const packageEntry = files.find((file) => ['package.json', 'tool.json', 'tool-pack.json'].includes(file.name));
    if (!packageEntry) throw new BadRequestException('Public Marketplace archive has no root manifest');
    const manifest = JSON.parse(await packageEntry.async('text')) as Record<string, unknown>;
    const publicManifest = (manifest.artifact && typeof manifest.artifact === 'object' ? manifest.artifact : manifest) as Record<string, unknown>;
    const expected = { ...publicManifest, type: submission.artifactType, version: submission.version };
    const canonical = (value: unknown) => JSON.stringify(canonicalToolArtifactValue(value));
    const digest = createHash('sha256').update(canonical(expected)).digest('hex');
    if (entry.digest !== `sha256:${digest}`) throw new BadRequestException('Publication catalog digest does not match the submission');
    const published = await this.getJson<unknown>(`${directory}/package.json`, artifactRef);
    if (canonical(published.value) !== canonical(expected)) throw new BadRequestException('Published manifest differs from the validated upload');
    for (const file of files) {
      if (file === packageEntry) continue;
      const path = file.name.replaceAll('\\', '/');
      if (path.startsWith('/') || path.split('/').includes('..')) throw new BadRequestException('Unsafe archive path');
      const encodedPath = `${directory}/${path}`.split('/').map(encodeURIComponent).join('/');
      const remote = await this.github<{ content: string }>('GET', `/contents/${encodedPath}?ref=${artifactRef}`);
      if (typeof remote.content !== 'string' || !Buffer.from(remote.content.replace(/\s/g, ''), 'base64').equals(await file.async('nodebuffer')))
        throw new BadRequestException(`Published file differs from the validated upload: ${path}`);
    }
  }

  private async requireAncestor(base: string, head: string): Promise<void> {
    const comparison = await this.github<{ status: string }>('GET', `/compare/${base}...${head}`);
    if (!['ahead', 'identical'].includes(comparison.status))
      throw new BadRequestException('Publication commit is not reachable from the confirmed marketplace history');
  }

  private async getJson<T>(path: string, ref: string): Promise<{ value: T; sha: string }> {
    const response = await this.github<{ content: string; sha: string }>('GET', `/contents/${path}?ref=${encodeURIComponent(ref)}`);
    return {
      value: JSON.parse(Buffer.from(response.content.replace(/\s/g, ''), 'base64').toString('utf8')) as T,
      sha: response.sha,
    };
  }

  private async github<T = unknown>(method: string, path: string, body?: unknown, allowNotFound = false): Promise<T> {
    const response = await fetch(`https://api.github.com/repos/${this.repository}${path}`, {
      method,
      signal: AbortSignal.timeout(30_000),
      headers: {
        authorization: `Bearer ${this.token}`,
        accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (allowNotFound && response.status === 404) return undefined as T;
    if (!response.ok) throw new Error(`GitHub publication failed: ${response.status} ${(await response.text()).slice(0, 500)}`);
    return (response.status === 204 ? undefined : await response.json()) as T;
  }
}
