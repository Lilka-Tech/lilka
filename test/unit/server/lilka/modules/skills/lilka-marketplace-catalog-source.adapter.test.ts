import { describe, expect, it } from 'bun:test';
import { resolveMarketplaceCatalogEntry } from '@/server/lilka/marketplace-catalog/domain/marketplace-catalog.schema';

describe('LilkaMarketplaceCatalogSourceAdapter v2 normalization', () => {
  it('resolves external skill sources to github repo paths', () => {
    const resolved = resolveMarketplaceCatalogEntry({
      id: 'find-skills',
      name: 'find-skills',
      description: 'Popular skill find-skills',
      type: 'skill',
      source: {
        kind: 'github',
        owner: 'vercel-labs',
        repo: 'skills',
        ref: '435076e78988e1e6ec40d00b0b1d76bdbbc5419a',
        path: 'skills/find-skills',
        format: 'auto',
      },
      digest: 'sha256:daf05dace491a209544f40c2aa32610fb1d949d9f9a728a2641a29bf6dac1d89',
      version: '1.0.0',
      downloads: 0,
      tags: [],
      publishedAt: '2026-08-29T00:00:00.000Z',
    });
    expect(resolved.repository).toBe('vercel-labs/skills');
    expect(resolved.path).toBe('skills/find-skills');
    expect(resolved.commit).toBe('435076e78988e1e6ec40d00b0b1d76bdbbc5419a');
  });
});
