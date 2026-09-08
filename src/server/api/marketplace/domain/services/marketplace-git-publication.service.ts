import { createHash, randomUUID } from 'node:crypto';
import { BadRequestException, Injectable } from '@nestjs/common';
import { loadJsZip } from '@/server/shared/helpers/jszip-runtime.helper';
import { canonicalToolArtifactValue } from '@/server/shared/schemas/custom-tool.schema';
import type { MarketplacePackageSubmissionEntity } from '../entities/marketplace.entities';

@Injectable()
export class MarketplaceGitPublicationService {
  private readonly repository = process.env.LILKA_MARKETPLACE_GITHUB_REPOSITORY ?? 'Lilka-Tech/lilka-marketplace';
  private readonly token = process.env.LILKA_MARKETPLACE_GITHUB_APP_TOKEN;

  async createProposal(submission: MarketplacePackageSubmissionEntity, archive: Uint8Array): Promise<string> {
    if (!this.token) throw new BadRequestException('Marketplace GitHub App token is not configured');
    if (submission.artifactType !== 'tool' && submission.artifactType !== 'toolPack')
      throw new BadRequestException('Git tool publication requires a tool artifact');
    const slug = submission.artifactRef.replace(/[^a-zA-Z0-9._-]/g, '-').toLowerCase();
    const directory = submission.artifactType === 'tool' ? `packages/free/tools/${slug}` : `packages/free/tool-packs/${slug}`;
    const JSZip = await loadJsZip();
    const zip = await JSZip.loadAsync(archive, { checkCRC32: true });
    const files = Object.values(zip.files).filter((entry) => !entry.dir);
    const packageEntry = files.find((entry) => entry.name === 'package.json' || entry.name === 'tool.json' || entry.name === 'tool-pack.json');
    if (!packageEntry) throw new BadRequestException('Public Marketplace archives must include package.json, tool.json or tool-pack.json at their root');
    const manifest = JSON.parse(await packageEntry.async('text')) as Record<string, unknown>;
    const publicManifest = (manifest.artifact && typeof manifest.artifact === 'object' ? manifest.artifact : manifest) as Record<string, unknown>;
    const packageJson = {
      ...publicManifest,
      type: submission.artifactType,
      version: submission.version,
    };
    const packageBytes = Buffer.from(`${JSON.stringify(packageJson, null, 2)}\n`);
    const packageDigest = createHash('sha256')
      .update(JSON.stringify(canonicalToolArtifactValue(packageJson)))
      .digest('hex');
    const base = await this.github<{ object: { sha: string } }>('GET', `/git/ref/heads/main`);
    const branch = `submission/${slug}-${submission.version.replace(/[^a-zA-Z0-9._-]/g, '-')}-${randomUUID().slice(0, 8)}`;
    await this.github('POST', '/git/refs', {
      ref: `refs/heads/${branch}`,
      sha: base.object.sha,
    });
    for (const entry of files) {
      const path = entry.name.replaceAll('\\', '/');
      if (path.startsWith('/') || path.startsWith('../') || path.includes('/../')) throw new BadRequestException(`Unsafe archive path: ${entry.name}`);
      if (entry === packageEntry) continue;
      await this.putContent(
        `${directory}/${path}`,
        await entry.async('base64'),
        branch,
        `feat(marketplace): add ${submission.artifactRef} ${submission.version}`,
      );
    }
    const artifactCommit = await this.putContent(
      `${directory}/package.json`,
      packageBytes.toString('base64'),
      branch,
      `feat(marketplace): add ${submission.artifactRef} ${submission.version}`,
    );
    const catalog = await this.getJson<{
      schemaVersion: 1;
      entries: Record<string, unknown>[];
    }>('catalog/tools.json', 'main');
    catalog.value.entries = catalog.value.entries.filter((entry) => `${entry.id}@${entry.version}` !== `${slug}@${submission.version}`);
    catalog.value.entries.push({
      id: slug,
      name: String(publicManifest.name ?? submission.artifactRef),
      description: String(publicManifest.description ?? ''),
      type: submission.artifactType,
      repository: this.repository,
      path: directory,
      commit: artifactCommit.commit.sha,
      digest: `sha256:${packageDigest}`,
      version: submission.version,
      downloads: 0,
      tags: Array.isArray(publicManifest.tags) ? publicManifest.tags : [],
      publishedAt: new Date().toISOString(),
    });
    await this.putContent(
      'catalog/tools.json',
      Buffer.from(`${JSON.stringify(catalog.value, null, 2)}\n`).toString('base64'),
      branch,
      `feat(catalog): propose ${submission.artifactRef}`,
      catalog.sha,
    );
    // biome-ignore lint/style/useNamingConvention: GitHub REST response field.
    const pr = await this.github<{ html_url: string }>('POST', '/pulls', {
      title: `feat(marketplace): publish ${submission.artifactRef}@${submission.version}`,
      head: branch,
      base: 'main',
      body: `Automated free ${submission.artifactType} submission.\n\nDigest: ${submission.declaredDigest}\nSubmission: ${submission.id}`,
    });
    return pr.html_url;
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
    const directory = submission.artifactType === 'tool' ? `packages/free/tools/${slug}` : `packages/free/tool-packs/${slug}`;
    const catalog = await this.getJson<{ entries: Record<string, unknown>[] }>('catalog/tools.json', commitSha);
    const matches = catalog.value.entries.filter((entry) => entry.id === slug && entry.version === submission.version);
    const entry = matches[0];
    if (
      matches.length !== 1 ||
      !entry ||
      entry.type !== submission.artifactType ||
      entry.repository !== this.repository ||
      entry.path !== directory ||
      typeof entry.commit !== 'string' ||
      !/^[a-f0-9]{40}$/.test(entry.commit)
    )
      throw new BadRequestException('Publication catalog does not match the submission');
    await this.requireAncestor(entry.commit, commitSha);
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
    const published = await this.getJson<unknown>(`${directory}/package.json`, entry.commit);
    if (canonical(published.value) !== canonical(expected)) throw new BadRequestException('Published manifest differs from the validated upload');
    for (const file of files) {
      if (file === packageEntry) continue;
      const path = file.name.replaceAll('\\', '/');
      if (path.startsWith('/') || path.split('/').includes('..')) throw new BadRequestException('Unsafe archive path');
      const encodedPath = `${directory}/${path}`.split('/').map(encodeURIComponent).join('/');
      const remote = await this.github<{ content: string }>('GET', `/contents/${encodedPath}?ref=${entry.commit}`);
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

  private async putContent(path: string, content: string, branch: string, message: string, initialSha?: string) {
    let sha: string | undefined = initialSha;

    const encodedPath = path.split('/').map(encodeURIComponent).join('/');
    if (!sha) {
      const existing = await this.github<{ sha: string } | undefined>('GET', `/contents/${encodedPath}?ref=${encodeURIComponent(branch)}`, undefined, true);
      sha = existing?.sha;
    }
    return this.github<{ commit: { sha: string } }>('PUT', `/contents/${encodedPath}`, { message, content, branch, ...(sha ? { sha } : {}) });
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
