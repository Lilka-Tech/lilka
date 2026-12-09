import { createHash } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { parseHookBundleYaml, parseHookYaml } from '@/server/shared/dotagents';
import {
  MARKETPLACE_CATALOG_ENTRIES_PATH,
  MARKETPLACE_CATALOG_PATH,
  MARKETPLACE_REPOSITORY,
} from '@/server/shared/marketplace/marketplace-repository.constants';
import { canonicalToolArtifactValue, ToolArtifactV1Schema, ToolPackArtifactV1Schema } from '@/server/shared/schemas/custom-tool.schema';
import { type PublishFreePackageInput, PublishFreePackageInputSchema } from '../domain/free-publication.schema';
import { type MarketplaceCatalogEntryV2, MarketplaceCatalogEntryV2Schema, MarketplaceCatalogV2Schema } from '../domain/marketplace-catalog.schema';
import { GhGithubClient, GithubRequestError } from './gh-github.client';

type GithubRepository = {
  full_name: string;
  default_branch: string;
  html_url: string;
  private: boolean;
  permissions?: { push?: boolean };
  parent?: { full_name: string };
};
type GithubTree = { sha: string; truncated?: boolean; tree: Array<{ path: string; type: string; sha: string; mode?: string }> };
type PreparedFile = { path: string; bytes: Buffer; sha: string };
const repoPath = (repository: string) => `repos/${repository}`;
const encodePath = (path: string) => path.split('/').map(encodeURIComponent).join('/');

export function safePublicationPath(value: string): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: Reject control characters in untrusted publication paths.
  if (!value || value.startsWith('/') || value.includes('\\') || /[\x00-\x1f\x7f]/.test(value))
    throw new BadRequestException('Package paths must be relative and contain no control characters.');
  const segments = value.split('/');
  if (segments.some((part) => !part || part === '.' || part === '..' || part.toLowerCase() === '.git'))
    throw new BadRequestException('Package paths cannot contain empty, dot, parent or .git segments.');
  return value;
}

export function prepareFreePublication(input: PublishFreePackageInput): { files: PreparedFile[]; digest: string } {
  safePublicationPath(input.path);
  const seen = new Set<string>();
  let total = 0;
  const files = input.files
    .map((file) => {
      const name = safePublicationPath(file.path);
      if (seen.has(name)) throw new BadRequestException(`Duplicate package file: ${name}`);
      seen.add(name);
      const bytes = Buffer.from(file.content, file.encoding === 'base64' ? 'base64' : 'utf8');
      if (file.encoding === 'base64' && bytes.toString('base64') !== file.content) throw new BadRequestException('Package base64 must use canonical encoding.');
      total += bytes.length;
      if (bytes.length > 8 * 1024 * 1024 || total > 64 * 1024 * 1024) throw new BadRequestException('Package exceeds the 8 MiB file or 64 MiB total limit.');
      return { path: name, bytes, sha: createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex') };
    })
    .sort((left, right) => left.path.localeCompare(right.path));
  for (const file of files) {
    if (files.some((other) => file.path.startsWith(`${other.path}/`))) throw new BadRequestException('A package file cannot also be a parent directory.');
  }
  const readJson = (name: string): Record<string, unknown> => {
    const file = files.find((candidate) => candidate.path === name);
    if (!file) throw new BadRequestException(`Package requires ${name}.`);
    if (file.bytes.length > 2 * 1024 * 1024) throw new BadRequestException('Package manifest exceeds 2 MiB.');
    try {
      const parsed = JSON.parse(file.bytes.toString('utf8'));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
      return parsed;
    } catch {
      throw new BadRequestException(`Invalid JSON manifest: ${name}`);
    }
  };
  if (input.type === 'plugin') {
    if (!input.pluginFormat) throw new BadRequestException('Choose the native plugin format.');
    const manifest = readJson(input.pluginFormat === 'codex' ? '.codex-plugin/plugin.json' : '.claude-plugin/plugin.json');
    if (manifest.version !== input.version || typeof manifest.name !== 'string' || !manifest.name.trim())
      throw new BadRequestException('Plugin manifest name/version does not match the publication.');
    const hash = createHash('sha256');
    for (const file of files) hash.update(file.path).update('\0').update(file.bytes).update('\0');
    return { files, digest: `sha256:${hash.digest('hex')}` };
  }
  const manifest = readJson('package.json');
  if (manifest.type !== input.type || (manifest.version ?? manifest.semver) !== input.version)
    throw new BadRequestException('Package type/version does not match the publication.');
  if (input.type === 'agent' && (!manifest.agent || typeof manifest.agent !== 'object'))
    throw new BadRequestException('Agent package requires an agent definition.');
  if (input.type === 'agency' && (!manifest.agency || typeof manifest.agency !== 'object'))
    throw new BadRequestException('Agency package requires an agency definition.');
  if (input.type === 'skill' && !seen.has('SKILL.md')) throw new BadRequestException('Skill package requires SKILL.md at its root.');
  if (input.type === 'theme' && (!manifest.tokens || typeof manifest.tokens !== 'object')) throw new BadRequestException('Theme package requires tokens.');
  if (input.type === 'iconTheme' && (!manifest.definition || typeof manifest.definition !== 'object'))
    throw new BadRequestException('Icon package requires a definition.');
  if (input.type === 'tool') ToolArtifactV1Schema.parse(manifest);
  if (input.type === 'toolPack') ToolPackArtifactV1Schema.parse(manifest);
  if (input.type === 'hook') {
    // A bundle package ships a bundle.yaml plus one YAML file per hook; a legacy
    // package inlines the hook YAML in package.json.
    if (typeof manifest.bundle === 'string') {
      const bundleFile = files.find((file) => file.path === manifest.bundle || file.path.endsWith(`/${manifest.bundle}`));
      if (!bundleFile) throw new BadRequestException(`Hook bundle manifest not found: ${manifest.bundle}`);
      const bundle = parseHookBundleYaml(bundleFile.bytes.toString('utf8'));
      const bundleRoot = bundleFile.path.slice(0, bundleFile.path.length - 'bundle.yaml'.length);
      for (const hook of bundle.hooks) {
        const file = files.find((candidate) => candidate.path === `${bundleRoot}${hook.file}` || candidate.path.endsWith(`/${hook.file}`));
        if (!file) throw new BadRequestException(`Hook bundle entry not found: ${hook.file}`);
        parseHookYaml(file.bytes.toString('utf8'));
      }
    } else {
      const hooks = Array.isArray(manifest.hooks) ? manifest.hooks : typeof manifest.yaml === 'string' ? [{ name: manifest.name, yaml: manifest.yaml }] : [];
      if (hooks.length === 0) throw new BadRequestException('Hook package requires a yaml field, a hooks list or a bundle manifest.');
      for (const hook of hooks) {
        if (!hook || typeof hook !== 'object' || typeof (hook as { yaml?: unknown }).yaml !== 'string') {
          throw new BadRequestException('Every hook package entry requires a yaml field.');
        }
        parseHookYaml((hook as { yaml: string }).yaml);
      }
    }
  }
  const digestValue = input.type === 'tool' || input.type === 'toolPack' ? canonicalToolArtifactValue(manifest) : manifest;
  return { files, digest: `sha256:${createHash('sha256').update(JSON.stringify(digestValue)).digest('hex')}` };
}

/** Payload commits live in the publisher's repository; the catalog PR carries metadata only. */
@Injectable()
export class FreeGitPublicationService {
  private readonly catalogRepository = process.env.LILKA_MARKETPLACE_GITHUB_REPOSITORY ?? MARKETPLACE_REPOSITORY;
  private readonly inFlight = new Map<string, Promise<unknown>>();
  constructor(private readonly github: GhGithubClient) {}

  async repositories() {
    const user = await this.github.request<{ login: string }>('GET', 'user');
    const repositories: GithubRepository[] = [];
    for (let page = 1; page <= 10; page++) {
      const batch = await this.github.request<GithubRepository[]>('GET', `user/repos?per_page=100&sort=updated&page=${page}`);
      repositories.push(...batch.filter((repo) => !repo.private && repo.permissions?.push && repo.full_name !== this.catalogRepository));
      if (batch.length < 100) break;
    }
    return {
      login: user.login,
      repositories: repositories.map((repo) => ({ fullName: repo.full_name, defaultBranch: repo.default_branch, url: repo.html_url })),
    };
  }

  async publish(raw: PublishFreePackageInput) {
    const input = PublishFreePackageInputSchema.parse(raw);
    const prepared = prepareFreePublication(input);
    const key = `${input.repository}/${input.path}`;
    if (this.inFlight.has(key)) throw new ConflictException('A publication for this path is already running.');
    const pending = this.perform(input, prepared);
    this.inFlight.set(key, pending);
    try {
      return await pending;
    } finally {
      this.inFlight.delete(key);
    }
  }

  private async perform(input: PublishFreePackageInput, prepared: ReturnType<typeof prepareFreePublication>) {
    const started = Date.now();
    // A generic class method avoids the generic-arrow (`<T,>() => ...`) form that
    // esbuild flags as reserved `.mts`/`.cts` syntax during tRPC generation.
    const request: <T>(method: string, endpoint: string, body?: unknown) => Promise<T> = (method, endpoint, body) =>
      this.timedRequest(started, method, endpoint, body);
    const user = await request<{ login: string }>('GET', 'user');
    const repository = await request<GithubRepository>('GET', repoPath(input.repository));
    if (repository.private || !repository.permissions?.push || input.repository.toLowerCase() === this.catalogRepository.toLowerCase())
      throw new BadRequestException('Choose a public payload repository you can push to, separate from the catalog.');
    const head = await request<{ object: { sha: string } }>('GET', `${repoPath(input.repository)}/git/ref/heads/${encodePath(repository.default_branch)}`);
    const commit = await request<{ tree: { sha: string } }>('GET', `${repoPath(input.repository)}/git/commits/${head.object.sha}`);
    const tree = await request<GithubTree>('GET', `${repoPath(input.repository)}/git/trees/${commit.tree.sha}?recursive=1`);
    if (tree.truncated) throw new BadRequestException('The repository tree is too large to verify publication safely. Choose a smaller repository.');
    const prefix = `${input.path}/`;
    const existing = tree.tree.filter((entry) => entry.type === 'blob' && entry.path.startsWith(prefix));
    const directoryCollision = tree.tree.some(
      (entry) =>
        (entry.type !== 'tree' && (entry.path === input.path || input.path.startsWith(`${entry.path}/`))) ||
        (entry.path.startsWith(prefix) && (entry.mode === '120000' || entry.type === 'commit')),
    );
    if (
      directoryCollision ||
      (existing.length &&
        (existing.length !== prepared.files.length ||
          prepared.files.some((file) => !existing.some((entry) => entry.path === prefix + file.path && entry.sha === file.sha))))
    )
      throw new ConflictException('This publication path already contains different content. Choose a new version/path; existing versions are immutable.');
    let artifactCommit = head.object.sha;
    if (!existing.length) {
      artifactCommit = await this.signedCommit(
        request,
        input.repository,
        repository.default_branch,
        head.object.sha,
        `feat(packages): publish ${input.type} ${input.name} ${input.version}`,
        prepared.files.map((file) => ({ path: prefix + file.path, contents: file.bytes.toString('base64') })),
      );
    }
    const [owner, repo] = input.repository.split('/');
    const slug =
      input.name
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9._-]+/g, '-')
        .replace(/^-|-$/g, '') || createHash('sha256').update(input.name).digest('hex').slice(0, 16);
    const entry: MarketplaceCatalogEntryV2 = {
      id: `${owner}/${repo}/${input.type}/${slug}`,
      name: input.name,
      description: input.description,
      type: input.type,
      source: { kind: 'github', owner, repo, ref: artifactCommit, path: input.path, format: input.pluginFormat ?? 'auto' },
      digest: prepared.digest,
      version: input.version,
      downloads: 0,
      tags: input.tags,
      publishedAt: new Date().toISOString(),
      ...(input.pluginFormat ? { pluginFormat: input.pluginFormat } : {}),
      ...(input.license ? { license: input.license } : {}),
    };
    const artifactUrl = `https://github.com/${input.repository}/tree/${artifactCommit}/${encodePath(input.path)}`;
    try {
      const proposal = await this.propose(request, user.login, entry);
      return { ...proposal, artifactCommit, artifactUrl, catalogEntry: proposal.catalogEntry ?? entry };
    } catch (error) {
      throw new BadRequestException(
        `Payload saved at ${artifactUrl}. The catalog proposal was not completed; retry with the same package. ${error instanceof Error ? error.message : 'GitHub request failed.'}`,
      );
    }
  }

  private timedRequest<T>(started: number, method: string, endpoint: string, body?: unknown): Promise<T> {
    if (Date.now() - started > 5 * 60_000) throw new BadRequestException('Publication timed out. Check the artifact repository before retrying.');
    return this.github.request<T>(method, endpoint, body);
  }

  private async signedCommit(
    request: <T>(method: string, endpoint: string, body?: unknown) => Promise<T>,
    repository: string,
    branch: string,
    expectedHeadOid: string,
    headline: string,
    additions: Array<{ path: string; contents: string }>,
  ): Promise<string> {
    // GitHub signs createCommitOnBranch commits and checks the expected head atomically.
    const result = await request<{ data?: { createCommitOnBranch?: { commit?: { oid: string } } }; errors?: unknown[] }>('POST', 'graphql', {
      query: 'mutation($input: CreateCommitOnBranchInput!) { createCommitOnBranch(input: $input) { commit { oid } } }',
      variables: {
        input: { branch: { repositoryNameWithOwner: repository, branchName: branch }, expectedHeadOid, message: { headline }, fileChanges: { additions } },
      },
    });
    const oid = result.data?.createCommitOnBranch?.commit?.oid;
    if (result.errors?.length || !oid || !/^[a-f0-9]{40}$/.test(oid))
      throw new ConflictException('GitHub could not create the signed commit. The branch may have changed; retry publication.');
    return oid;
  }

  private async propose(request: <T>(method: string, endpoint: string, body?: unknown) => Promise<T>, login: string, entry: MarketplaceCatalogEntryV2) {
    const upstream = await request<GithubRepository>('GET', repoPath(this.catalogRepository));
    const head = await request<{ object: { sha: string } }>('GET', `${repoPath(this.catalogRepository)}/git/ref/heads/${encodePath(upstream.default_branch)}`);
    const getCatalog = async (file: string) => {
      const response = await request<{ content: string }>('GET', `${repoPath(this.catalogRepository)}/contents/${file}?ref=${head.object.sha}`);
      const parsed = JSON.parse(Buffer.from(response.content.replace(/\s/g, ''), 'base64').toString('utf8'));
      MarketplaceCatalogV2Schema.parse(parsed);
      return parsed as ReturnType<typeof MarketplaceCatalogV2Schema.parse>;
    };
    const index = await getCatalog(`${MARKETPLACE_CATALOG_PATH}/index.json`);
    const entryFile = `${MARKETPLACE_CATALOG_ENTRIES_PATH}/${createHash('sha256').update(`${entry.type}:${entry.id}@${entry.version}`).digest('hex')}.json`;
    let prior = index.entries.find((candidate) => candidate.id === entry.id && candidate.version === entry.version);
    try {
      const file = await request<{ content: string }>('GET', `${repoPath(this.catalogRepository)}/contents/${entryFile}?ref=${head.object.sha}`);
      prior = MarketplaceCatalogEntryV2Schema.parse(JSON.parse(Buffer.from(file.content.replace(/\s/g, ''), 'base64').toString('utf8')));
    } catch (error) {
      if (!(error instanceof GithubRequestError) || error.status !== 404) throw error;
    }
    if (prior) {
      if (
        prior.digest !== entry.digest ||
        prior.source.owner !== entry.source.owner ||
        prior.source.repo !== entry.source.repo ||
        prior.source.path !== entry.source.path
      )
        throw new ConflictException('The catalog version already points to different content. Publish a new version.');
      return { status: 'alreadyPublished' as const, pullRequestUrl: null, catalogEntry: prior };
    }
    const branch = `lilka/catalog-entry-${createHash('sha256').update(`${entry.id}@${entry.version}:${entry.digest}`).digest('hex').slice(0, 24)}`;
    const forkName = this.catalogRepository.split('/')[1];
    let fork = upstream;
    if (this.catalogRepository.split('/')[0].toLowerCase() !== login.toLowerCase()) {
      try {
        fork = await request<GithubRepository>('GET', `repos/${login}/${forkName}`);
      } catch (error) {
        if (!(error instanceof GithubRequestError) || error.status !== 404) throw error;
        fork = await request<GithubRepository>('POST', `${repoPath(this.catalogRepository)}/forks`, {});
      }
      if (fork.parent?.full_name.toLowerCase() !== this.catalogRepository.toLowerCase())
        throw new BadRequestException('The existing repository with the catalog name is not a fork of the catalog.');
    }
    const existingPr = await request<Array<{ html_url: string }>>(
      'GET',
      `${repoPath(this.catalogRepository)}/pulls?state=open&head=${encodeURIComponent(`${login}:${branch}`)}`,
    );

    let branchHead: string;
    try {
      branchHead = (await request<{ object: { sha: string } }>('GET', `${repoPath(fork.full_name)}/git/ref/heads/${encodePath(branch)}`)).object.sha;
    } catch (error) {
      if (!(error instanceof GithubRequestError) || error.status !== 404) throw error;
      await request('POST', `${repoPath(fork.full_name)}/git/refs`, { ref: `refs/heads/${branch}`, sha: head.object.sha });
      branchHead = head.object.sha;
    }
    const files = [{ path: entryFile, content: `${JSON.stringify(entry, null, 2)}\n` }];
    await this.signedCommit(
      request,
      fork.full_name,
      branch,
      branchHead,
      `feat(catalog): reference ${entry.name} ${entry.version}`,
      files.map((file) => ({ path: file.path, contents: Buffer.from(file.content).toString('base64') })),
    );
    if (existingPr[0]) return { status: 'proposed' as const, pullRequestUrl: existingPr[0].html_url, catalogEntry: entry };
    const pr = await request<{ html_url: string }>('POST', `${repoPath(this.catalogRepository)}/pulls`, {
      title: `feat(catalog): add ${entry.name} ${entry.version}`,
      head: `${login}:${branch}`,
      base: upstream.default_branch,
      body: `Adds a free ${entry.type} reference. Package files remain in the publisher repository; this PR contains catalog metadata only.\n\nSource: https://github.com/${entry.source.owner}/${entry.source.repo}/tree/${entry.source.ref}/${encodePath(entry.source.path)}\nVersion: ${entry.version}\nDigest: ${entry.digest}\n\nValidation: package identity and digest verified locally; immutable payload path and non-forced Git updates preserve existing content.`,
    });
    return { status: 'proposed' as const, pullRequestUrl: pr.html_url, catalogEntry: entry };
  }
}
