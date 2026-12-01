import { describe, expect, it } from 'bun:test';
import { createHash } from 'node:crypto';
import { FreeGitPublicationService, prepareFreePublication } from '@/server/lilka/marketplace-catalog/application/free-git-publication.service';
import { type GhGithubClient, GithubRequestError } from '@/server/lilka/marketplace-catalog/application/gh-github.client';
import { PublishFreePackageInputSchema } from '@/server/lilka/marketplace-catalog/domain/free-publication.schema';

const tool = {
  schemaVersion: 1,
  type: 'tool',
  ref: 'tool:smoke',
  name: 'Smoke',
  runtimeName: 'smoke',
  description: 'Smoke tool',
  version: '1.0.0',
  executor: { type: 'http', url: 'https://example.com' },
};
function input(type = 'agent') {
  const manifest =
    type === 'tool'
      ? tool
      : type === 'toolPack'
        ? { schemaVersion: 1, type, ref: 'pack:smoke', name: 'Smoke', description: 'Smoke pack', version: '1.0.0', tools: [tool] }
        : {
            type,
            name: 'Smoke',
            version: '1.0.0',
            ...(type === 'hook'
              ? {
                  yaml: 'schema: 1\nname: smoke\nevent: user_message_before\nsteps:\n  - action:\n      kind: command\n      argv: [bun, run, check]\n',
                }
              : {}),
            ...(type === 'agent'
              ? { agent: { name: 'Smoke', systemPrompt: 'A user prompt.' } }
              : type === 'agency'
                ? { agency: { name: 'Smoke', steps: [] }, agents: [] }
                : type === 'theme'
                  ? { tokens: { '--lk-bg': '#abcdef' } }
                  : type === 'iconTheme'
                    ? { definition: { file: 'file.svg' }, assets: { 'file.svg': '<svg />' } }
                    : {}),
          };
  const files =
    type === 'plugin'
      ? [{ path: '.codex-plugin/plugin.json', content: JSON.stringify({ name: 'smoke', version: '1.0.0' }) }]
      : [{ path: 'package.json', content: JSON.stringify(manifest) }];
  if (type === 'skill') files.push({ path: 'SKILL.md', content: '---\nname: smoke\ndescription: Smoke skill\n---\nKeep this prompt.' });
  return PublishFreePackageInputSchema.parse({
    repository: 'author/packages',
    path: `packages/${type}/smoke/1.0.0`,
    type,
    name: 'Smoke',
    description: 'Smoke public listing',
    version: '1.0.0',
    pluginFormat: type === 'plugin' ? 'codex' : undefined,
    files,
  });
}

class FakeGithub {
  calls: Array<{ method: string; path: string; body: any }> = [];
  blobs: Record<string, Buffer> = {};
  sourceTree: Array<{ path: string; sha: string; type: string }> = [];
  branchExists = false;
  openPr = false;
  failProposal = false;
  conflictUpdate = false;
  catalogEntries: any[] = [];
  registryEntry: any = null;
  async request<T>(method: string, path: string, body?: any): Promise<T> {
    this.calls.push({ method, path, body });
    let output: unknown;
    const catalog = { schemaVersion: 2, version: 1, generatedAt: '2026-09-09T00:00:00.000Z', commit: 'a'.repeat(40), entries: this.catalogEntries };
    if (path === 'graphql') {
      const change = body.variables.input;
      if (this.conflictUpdate) return { errors: [{ message: 'Concurrent update' }] } as T;
      if (change.branch.repositoryNameWithOwner === 'author/packages')
        this.sourceTree = change.fileChanges.additions.map((file: any) => {
          const bytes = Buffer.from(file.contents, 'base64');
          return { path: file.path, type: 'blob', sha: createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex') };
        });
      output = { data: { createCommitOnBranch: { commit: { oid: 'c'.repeat(40) } } } };
    } else if (path === 'user') output = { login: 'author' };
    else if (path === 'repos/author/packages') output = { full_name: 'author/packages', default_branch: 'main', private: false, permissions: { push: true } };
    else if (path === 'repos/Lilka-Tech/lilka-marketplace') output = { full_name: 'Lilka-Tech/lilka-marketplace', default_branch: 'main', private: false };
    else if (path === 'repos/author/lilka-marketplace')
      output = { full_name: 'author/lilka-marketplace', default_branch: 'main', parent: { full_name: 'Lilka-Tech/lilka-marketplace' } };
    else if (path.includes('/contents/catalog/entries/')) {
      if (!this.registryEntry) throw new GithubRequestError(404, 'No reference yet');
      output = { content: Buffer.from(JSON.stringify(this.registryEntry)).toString('base64') };
    } else if (path.includes('/contents/catalog/')) output = { content: Buffer.from(JSON.stringify(catalog)).toString('base64') };
    else if (path.includes('/git/ref/heads/lilka/')) {
      if (!this.branchExists) throw new GithubRequestError(404, 'Missing ref');
      output = { object: { sha: 'c'.repeat(40) } };
    } else if (path.includes('/git/ref/heads/')) output = { object: { sha: 'a'.repeat(40) } };
    else if (path.includes('/git/commits/') && method === 'GET') output = { tree: { sha: 'b'.repeat(40) } };
    else if (path.includes('/git/trees/') && method === 'GET') output = { sha: 'b'.repeat(40), tree: this.sourceTree };
    else if (path.endsWith('/git/blobs')) {
      const bytes = Buffer.from(body.content, 'base64');
      const sha = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
      this.blobs[sha] = bytes;
      output = { sha };
    } else if (path.endsWith('/git/trees') && method === 'POST') {
      if (path.startsWith('repos/author/packages/')) this.sourceTree = body.tree;
      output = { sha: 'd'.repeat(40) };
    } else if (path.endsWith('/git/commits')) output = { sha: 'c'.repeat(40) };
    else if (path.endsWith('/git/refs')) {
      this.branchExists = true;
      output = {};
    } else if (path.includes('/git/refs/') && method === 'PATCH') {
      if (this.conflictUpdate && path.startsWith('repos/author/packages/')) throw new GithubRequestError(422, 'Concurrent update');
      output = {};
    } else if (path.includes('/pulls?')) output = this.openPr ? [{ html_url: 'https://github.com/Lilka-Tech/lilka-marketplace/pull/10' }] : [];
    else if (path.endsWith('/pulls') && method === 'POST') {
      if (this.failProposal) throw new GithubRequestError(422, 'PR rejected');
      this.openPr = true;
      output = { html_url: 'https://github.com/Lilka-Tech/lilka-marketplace/pull/10' };
    } else throw new Error(`${method} ${path}`);
    return output as T;
  }
}

describe('free Git publication', () => {
  for (const type of ['agent', 'agency', 'skill', 'theme', 'iconTheme', 'plugin', 'tool', 'toolPack']) {
    it(`${type}: publishes payload only to author and reference only to catalog, with repeat idempotence`, async () => {
      const gh = new FakeGithub();
      const publisher = new FreeGitPublicationService(gh as GhGithubClient);
      const result = await publisher.publish(input(type));
      expect(result.status).toBe('proposed');
      expect(result.catalogEntry.source.repo).toBe('packages');
      expect(result.catalogEntry.source.ref).toMatch(/^[a-f0-9]{40}$/);
      const catalogTree = gh.calls.find(
        (call) => call.path === 'graphql' && call.body.variables.input.branch.repositoryNameWithOwner === 'author/lilka-marketplace',
      )!;
      expect(
        catalogTree.body.variables.input.fileChanges.additions.every(
          (file: any) => file.path.startsWith('catalog/') && !Buffer.from(file.contents, 'base64').toString().includes('A user prompt.'),
        ),
      ).toBe(true);
      expect(gh.calls.filter((call) => call.path === 'graphql').every((call) => /^[a-f0-9]{40}$/.test(call.body.variables.input.expectedHeadOid))).toBe(true);
      const before = gh.calls.length;
      const again = await publisher.publish(input(type));
      expect(again.pullRequestUrl).toBe(result.pullRequestUrl);
      expect(gh.calls.slice(before).filter((call) => call.path.endsWith('/git/blobs') || (call.path.endsWith('/pulls') && call.method === 'POST'))).toEqual([]);
    });
  }
  it('leaves concurrent entries untouched and repairs its own open proposal on retry', async () => {
    const gh = new FakeGithub();
    const publisher = new FreeGitPublicationService(gh as GhGithubClient);
    const first = await publisher.publish(input());
    const existing: any = { ...first.catalogEntry, id: 'other/existing', name: 'Existing' };
    delete existing.downloads;
    delete existing.tags;
    delete existing.source.format;
    gh.catalogEntries = [existing];
    const before = gh.calls.length;
    await publisher.publish(input());
    const commit = gh.calls
      .slice(before)
      .find((call) => call.path === 'graphql' && call.body.variables.input.branch.repositoryNameWithOwner === 'author/lilka-marketplace');
    expect(commit).toBeDefined();
    const catalog = JSON.parse(Buffer.from(commit!.body.variables.input.fileChanges.additions[0].contents, 'base64').toString());
    expect(catalog.id).toBe(first.catalogEntry.id);
    expect(catalog.digest).toBe(first.catalogEntry.digest);
    expect(commit!.body.variables.input.fileChanges.additions).toHaveLength(1);
    expect(commit!.body.variables.input.fileChanges.additions[0].path).toMatch(/^catalog\/entries\/[a-f0-9]{64}\.json$/);
    expect(JSON.stringify(commit!.body.variables.input.fileChanges)).not.toContain('other/existing');
    expect(gh.calls.slice(before).some((call) => call.path.endsWith('/pulls') && call.method === 'POST')).toBe(false);
  });
  it('recognizes a merged registry entry before generated indexes refresh', async () => {
    const gh = new FakeGithub();
    const publisher = new FreeGitPublicationService(gh as GhGithubClient);
    const first = await publisher.publish(input());
    gh.registryEntry = first.catalogEntry;
    const before = gh.calls.length;
    expect((await publisher.publish(input())).status).toBe('alreadyPublished');
    expect(
      gh.calls.slice(before).some((call) => call.path === 'graphql' && call.body.variables.input.branch.repositoryNameWithOwner === 'author/lilka-marketplace'),
    ).toBe(false);
    gh.registryEntry = { ...first.catalogEntry, digest: 'sha256:' + 'f'.repeat(64) };
    await expect(publisher.publish(input())).rejects.toThrow('different content');
  });
  it('rejects traversal, duplicate files and malformed content before GitHub writes', () => {
    expect(() => prepareFreePublication({ ...input(), path: '../escape' })).toThrow('paths');
    const value = input();
    value.files.push(value.files[0]);
    expect(() => prepareFreePublication(value)).toThrow('Duplicate');
    expect(() => prepareFreePublication({ ...input(), files: [{ path: 'package.json', content: 'invalid!', encoding: 'base64' }] })).toThrow('base64');
  });
  it('protects existing different payload versions and concurrent Git branch updates', async () => {
    const gh = new FakeGithub();
    const publisher = new FreeGitPublicationService(gh as GhGithubClient);
    await publisher.publish(input());
    const changed = input();
    changed.files[0].content = changed.files[0].content.replace('A user prompt.', 'Changed prompt.');
    await expect(publisher.publish(changed)).rejects.toThrow('immutable');
    const concurrent = new FakeGithub();
    concurrent.conflictUpdate = true;
    await expect(new FreeGitPublicationService(concurrent as GhGithubClient).publish(input())).rejects.toThrow('branch may have changed');
    expect(concurrent.calls.some((call) => call.path.endsWith('/pulls'))).toBe(false);
  });
  it('reports the durable artifact location on partial PR failure and allows retry', async () => {
    const gh = new FakeGithub();
    gh.failProposal = true;
    const publisher = new FreeGitPublicationService(gh as GhGithubClient);
    await expect(publisher.publish(input())).rejects.toThrow('Payload saved at https://github.com/author/packages/tree/');
    gh.failProposal = false;
    expect((await publisher.publish(input())).status).toBe('proposed');
  });
});

it('accepts a hook package whose YAML parses and rejects an invalid hook definition', () => {
  expect(() => prepareFreePublication(input('hook'))).not.toThrow();
  const invalid = input('hook');
  invalid.files[0].content = JSON.stringify({ type: 'hook', name: 'Smoke', version: '1.0.0', yaml: 'schema: 1\nsteps: []\n' });
  expect(() => prepareFreePublication(invalid)).toThrow();
});
