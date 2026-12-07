import { describe, expect, it } from 'bun:test';
import { createHash } from 'node:crypto';
import { MarketplaceGitPublicationService } from '@/server/marketplace/marketplace/domain/services/marketplace-git-publication.service';
import { loadJsZip } from '@/server/shared/helpers/jszip-runtime.helper';
import { canonicalToolArtifactValue } from '@/server/shared/schemas/custom-tool.schema';

const publicationCommit = '3'.repeat(40);
const directory = 'src/assets/marketplace/packages/free/tools/local.tool.owned';

async function fixture() {
  const JSZip = await loadJsZip();
  const zip = new JSZip();
  const manifest = { schemaVersion: 1, type: 'tool', ref: 'local.tool.owned', name: 'Owned fixture', version: '1.0.0' };
  zip.file('package.json', JSON.stringify(manifest));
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
  const digest = `sha256:${createHash('sha256')
    .update(JSON.stringify(canonicalToolArtifactValue(manifest)))
    .digest('hex')}`;
  return { archive, submission, manifest, digest };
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
  it('rejects the retired central free publisher before any GitHub write', async () => {
    const { archive, submission } = await fixture();
    await withGithub(
      () => {
        throw new Error('No network expected');
      },
      async (service) => {
        await expect(service.createProposal(submission, archive)).rejects.toThrow('Publish to GitHub');
      },
    );
  });

  it('rejects a reachable publication whose artifact differs from the validated upload', async () => {
    const { archive, submission } = await fixture();
    await withGithub(
      (path) => {
        if (path.startsWith('/compare/')) return Response.json({ status: 'ahead' });
        if (path.includes('/src/assets/marketplace/catalog/index.json'))
          return Response.json({ content: Buffer.from(JSON.stringify({ schemaVersion: 2, entries: [] })).toString('base64'), sha: 'catalog-blob' });
        if (path.includes('/contents/')) return Response.json([{ name: 'package.json' }]);
        throw new Error('Unexpected GitHub fixture request: ' + path);
      },
      async (service) => {
        await expect(service.verifyMergedPublication(submission, publicationCommit, archive)).rejects.toThrow();
      },
    );
  });

  it('accepts a V2 catalog entry that points at the validated in-repository payload', async () => {
    const { archive, submission, manifest, digest } = await fixture();
    const entry = {
      id: 'local.tool.owned',
      name: 'Owned fixture',
      type: 'tool',
      version: '1.0.0',
      digest,
      publishedAt: '2026-12-03T00:00:00.000Z',
      source: { kind: 'github', owner: 'owned', repo: 'review-fixture', ref: publicationCommit, path: directory, format: 'auto' },
    };
    await withGithub(
      (path) => {
        if (path.startsWith('/compare/')) return Response.json({ status: 'ahead' });
        if (path.includes('/src/assets/marketplace/catalog/index.json'))
          return Response.json({ content: Buffer.from(JSON.stringify({ schemaVersion: 2, entries: [entry] })).toString('base64'), sha: 'catalog-blob' });
        if (path.includes(`/contents/${directory}/package.json`)) return Response.json({ content: Buffer.from(JSON.stringify(manifest)).toString('base64') });
        if (path.includes(`/contents/${directory}/README.md`)) return Response.json({ content: Buffer.from('Owned public documentation').toString('base64') });
        throw new Error('Unexpected GitHub fixture request: ' + path);
      },
      async (service) => {
        await expect(service.verifyMergedPublication(submission, publicationCommit, archive)).resolves.toBeUndefined();
      },
    );
  });
});
