import { describe, expect, it } from 'bun:test';
import { createHash } from 'node:crypto';
import { MarketplaceGitPublicationService } from '@/server/api/marketplace/domain/services/marketplace-git-publication.service';
import { loadJsZip } from '@/server/shared/helpers/jszip-runtime.helper';

const baseCommit = '1'.repeat(40);
const artifactCommit = '2'.repeat(40);
const publicationCommit = '3'.repeat(40);

async function fixture() {
  const JSZip = await loadJsZip();
  const zip = new JSZip();
  zip.file('package.json', JSON.stringify({ schemaVersion: 1, type: 'tool', ref: 'local.tool.owned', name: 'Owned fixture', version: '1.0.0' }));
  zip.file('README.md', 'Owned public documentation');
  const archive = await zip.generateAsync({ type: 'uint8array' });
  const submission = {
    id: 'owned-submission',
    artifactRef: 'local.tool.owned',
    artifactType: 'tool',
    version: '1.0.0',
    declaredDigest: createHash('sha256').update(archive).digest('hex'),
    commercial: { licenseCode: 'MIT' },
  } as any;
  return { archive, submission };
}

async function withGithub(
  handler: (path: string, init: RequestInit) => Response | Promise<Response>,
  work: (service: MarketplaceGitPublicationService) => Promise<void>,
) {
  const originalFetch = globalThis.fetch;
  const originalToken = process.env.LILKA_MARKETPLACE_GITHUB_APP_TOKEN;
  const originalRepo = process.env.LILKA_MARKETPLACE_GITHUB_REPOSITORY;
  process.env.LILKA_MARKETPLACE_GITHUB_APP_TOKEN = 'owned-test-token';
  process.env.LILKA_MARKETPLACE_GITHUB_REPOSITORY = 'owned/review-fixture';
  globalThis.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
    expect(url.origin).toBe('https://api.github.com');
    expect(url.pathname.startsWith('/repos/owned/review-fixture/')).toBe(true);
    return handler(url.pathname.replace('/repos/owned/review-fixture', '') + url.search, init);
  }) as typeof fetch;
  try {
    await work(new MarketplaceGitPublicationService());
  } finally {
    globalThis.fetch = originalFetch;
    if (originalToken === undefined) delete process.env.LILKA_MARKETPLACE_GITHUB_APP_TOKEN;
    else process.env.LILKA_MARKETPLACE_GITHUB_APP_TOKEN = originalToken;
    if (originalRepo === undefined) delete process.env.LILKA_MARKETPLACE_GITHUB_REPOSITORY;
    else process.env.LILKA_MARKETPLACE_GITHUB_REPOSITORY = originalRepo;
  }
}

describe('Marketplace free Git publication', () => {
  it('pins the catalog entry to the commit that actually contains the artifact', async () => {
    const { archive, submission } = await fixture();
    let catalog: any;
    await withGithub(
      (path, init) => {
        if (path === '/git/ref/heads/main') return Response.json({ object: { sha: baseCommit } });
        if (path === '/git/refs') return Response.json({ ref: 'owned-branch' }, { status: 201 });
        if (path === '/contents/catalog/tools.json?ref=main')
          return Response.json({ content: Buffer.from(JSON.stringify({ schemaVersion: 1, entries: [] })).toString('base64'), sha: 'catalog-blob' });
        if (init.method === 'GET' && path.includes('?ref=submission%2F')) return Response.json({ message: 'Not found' }, { status: 404 });
        if (init.method === 'PUT') {
          const body = JSON.parse(init.body as string);
          if (path === '/contents/catalog/tools.json') catalog = JSON.parse(Buffer.from(body.content, 'base64').toString());
          return Response.json({ commit: { sha: path.endsWith('/package.json') ? artifactCommit : publicationCommit } });
        }
        if (path === '/pulls') return Response.json({ html_url: 'https://github.com/owned/review-fixture/pull/1' });
        throw new Error('Unexpected GitHub fixture request: ' + path);
      },
      async (service) => {
        await service.createProposal(submission, archive);
        expect(catalog.entries[0].commit).toBe(artifactCommit);
      },
    );
  });

  it('rejects a reachable publication whose artifact differs from the validated upload', async () => {
    const { archive, submission } = await fixture();
    await withGithub(
      (path) => {
        if (path.startsWith('/compare/')) return Response.json({ status: 'ahead' });
        if (path.includes('catalog/tools.json'))
          return Response.json({ content: Buffer.from(JSON.stringify({ schemaVersion: 1, entries: [] })).toString('base64'), sha: 'catalog-blob' });
        if (path.includes('/contents/')) return Response.json([{ name: 'package.json' }]);
        throw new Error('Unexpected GitHub fixture request: ' + path);
      },
      async (service) => {
        await expect(service.verifyMergedPublication(submission, publicationCommit, archive)).rejects.toThrow();
      },
    );
  });
  for (const corruption of ['none', 'manifest', 'support-file', 'catalog-digest', 'artifact-history', 'main-history', 'archive'] as const) {
    it(`verifies the complete proposal round trip: ${corruption}`, async () => {
      const { archive, submission } = await fixture();
      const contents = new Map<string, string>();
      await withGithub(
        (path, init) => {
          if (path === '/git/ref/heads/main') return Response.json({ object: { sha: baseCommit } });
          if (path === '/git/refs') return Response.json({ ref: 'owned-branch' }, { status: 201 });
          if (init.method === 'GET' && path.includes('?ref=submission%2F')) return Response.json({ message: 'Not found' }, { status: 404 });
          if (init.method === 'PUT') {
            const body = JSON.parse(init.body as string);
            contents.set(path, body.content);
            return Response.json({ commit: { sha: path.endsWith('/package.json') ? artifactCommit : publicationCommit } });
          }
          if (path === '/contents/catalog/tools.json?ref=main')
            return Response.json({ content: Buffer.from(JSON.stringify({ schemaVersion: 1, entries: [] })).toString('base64'), sha: 'catalog-blob' });
          if (path === '/pulls') return Response.json({ html_url: 'https://github.com/owned/review-fixture/pull/1' });
          if (path.startsWith('/compare/')) {
            const divergent =
              (corruption === 'main-history' && path.endsWith('...main')) || (corruption === 'artifact-history' && path.endsWith(`...${publicationCommit}`));
            return Response.json({ status: divergent ? 'diverged' : 'ahead' });
          }
          if (path.startsWith('/contents/')) {
            expect(path.endsWith(`?ref=${path.includes('catalog/') ? publicationCommit : artifactCommit}`)).toBe(true);
            let content = contents.get(path.split('?')[0]!);
            if (corruption === 'manifest' && path.includes('/package.json?')) content = Buffer.from('{}').toString('base64');
            if (corruption === 'support-file' && path.includes('/README.md?')) content = Buffer.from('changed documentation').toString('base64');
            if (corruption === 'catalog-digest' && path.includes('catalog/')) {
              const catalog = JSON.parse(Buffer.from(content!, 'base64').toString());
              catalog.entries[0].digest = 'sha256:' + '0'.repeat(64);
              content = Buffer.from(JSON.stringify(catalog)).toString('base64');
            }
            return Response.json({ content, sha: 'owned-blob' });
          }
          throw new Error('Unexpected GitHub fixture request: ' + path);
        },
        async (service) => {
          await service.createProposal(submission, archive);
          const verification = service.verifyMergedPublication(submission, publicationCommit, corruption === 'archive' ? new Uint8Array([1, 2, 3]) : archive);
          if (corruption === 'none') await expect(verification).resolves.toBeUndefined();
          else await expect(verification).rejects.toThrow();
        },
      );
    });
  }

  it('supplies the existing blob SHA when publishing the next version', async () => {
    const { archive, submission } = await fixture();
    await withGithub(
      (path, init) => {
        if (path === '/git/ref/heads/main') return Response.json({ object: { sha: baseCommit } });
        if (path === '/git/refs') return Response.json({ ref: 'owned-branch' }, { status: 201 });
        if (path === '/contents/catalog/tools.json?ref=main')
          return Response.json({ content: Buffer.from(JSON.stringify({ schemaVersion: 1, entries: [] })).toString('base64'), sha: 'catalog-blob' });
        if (init.method === 'GET' && path.startsWith('/contents/')) return Response.json({ sha: 'existing-file-blob' });
        if (init.method === 'GET' && path.includes('?ref=submission%2F')) return Response.json({ message: 'Not found' }, { status: 404 });
        if (init.method === 'PUT') {
          const body = JSON.parse(init.body as string);
          if (path !== '/contents/catalog/tools.json' && body.sha !== 'existing-file-blob')
            return Response.json({ message: 'sha was not supplied' }, { status: 422 });
          return Response.json({ commit: { sha: artifactCommit } });
        }
        if (path === '/pulls') return Response.json({ html_url: 'https://github.com/owned/review-fixture/pull/2' });
        throw new Error('Unexpected GitHub fixture request: ' + path);
      },
      async (service) => {
        await expect(service.createProposal(submission, archive)).resolves.toContain('/pull/2');
      },
    );
  });
});
