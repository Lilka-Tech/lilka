import { describe, expect, it } from 'bun:test';
import { canonicalDigest, validateEntry } from '../../../src/infrastructure/repo/scripts/marketplace/catalog-contract.mjs';
import { compileEntries, entryPath } from '../../../src/infrastructure/repo/scripts/marketplace/entry-registry.mjs';

const payload = { type: 'agent', name: 'Official', version: '1.0.0', agent: { name: 'Official' } };
const inRepo = {
  id: 'official',
  name: 'Official',
  type: 'agent',
  version: '1.0.0',
  publishedAt: '2026-12-03T00:00:00.000Z',
  digest: canonicalDigest(payload),
  source: {
    kind: 'github',
    owner: 'Lilka-Tech',
    repo: 'lilka',
    ref: 'in-repo',
    path: 'src/assets/marketplace/packages/free/agents/official',
    format: 'auto',
  },
};
const external = {
  ...inRepo,
  id: 'external',
  source: { ...inRepo.source, owner: 'author', repo: 'packages', ref: 'b'.repeat(40), path: 'agents/external' },
};

describe('marketplace catalog contract', () => {
  it('accepts official in-repository references and immutable external references', () => {
    expect(validateEntry(inRepo)).toBe(inRepo);
    expect(validateEntry(external)).toBe(external);
  });

  it('rejects paths outside the official package tree, mutable refs and the legacy catalog repository', () => {
    expect(() => validateEntry({ ...inRepo, source: { ...inRepo.source, path: 'packages/free/agents/official' } })).toThrow();
    expect(() => validateEntry({ ...external, source: { ...external.source, ref: 'main' } })).toThrow();
    expect(() => validateEntry({ ...external, source: { ...external.source, owner: 'Lilka-Tech', repo: 'lilka-marketplace' } })).toThrow();
  });

  it('compiles independent entries and keeps version identities distinct', () => {
    const newer = { ...inRepo, version: '1.0.1', digest: `sha256:${'c'.repeat(64)}` };
    expect(entryPath(inRepo)).not.toBe(entryPath(newer));
    const result = compileEntries([external, inRepo, newer]);
    expect(result.agents.map((entry) => `${entry.id}@${entry.version}`)).toEqual(['external@1.0.0', 'official@1.0.0', 'official@1.0.1']);
    expect(result.skills).toEqual([]);
  });
});
