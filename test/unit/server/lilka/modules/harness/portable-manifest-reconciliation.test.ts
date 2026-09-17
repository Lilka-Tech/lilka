import { describe, expect, it } from 'bun:test';
import { createHash } from 'node:crypto';
import {
  deletePortableResource,
  mergePortableTombstones,
  PortableManifestSchema,
  restorePortableResource,
} from '@/server/lilka/harness/portable/portable-manifest.schema';
import { PortableProjectionCheckpoint, type PortableResourceState, reconcilePortableResource } from '@/server/lilka/harness/portable/portable-reconciler';

const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const state = (value: string, path = 'guides/type/one.md', generation = 1): PortableResourceState => ({
  kind: 'guide',
  id: 'one',
  path,
  digest: digest(value),
  generation,
  dbRevision: value,
});
const manifest = () =>
  PortableManifestSchema.parse({
    schemaVersion: 1,
    project: { id: 'project' },
    resources: [{ ...state('a'), dbRevision: '1' }],
    aliases: {},
    migration: { source: null, sourceVersion: null, migratedAt: null, backupPath: null, incomplete: false },
    checkpoint: { reconciledAt: null, revision: 0 },
    tombstones: [],
  });

describe('portable manifest and reconciliation', () => {
  it('prevents resurrection and restores only with a newer generation', () => {
    const removed = deletePortableResource(manifest(), { kind: 'guide', id: 'one' }, '2026-09-17T10:00:00.000Z');
    expect(removed.resources).toHaveLength(0);
    expect(reconcilePortableResource({ base: state('a'), local: null, filesystem: state('a'), tombstoneGeneration: 2 }).classification).toBe('delete');
    const restored = restorePortableResource(removed, { ...state('b', 'guides/type/one.md', 1), dbRevision: '2' });
    expect(restored.resources[0]?.generation).toBe(3);
    expect(restored.tombstones).toHaveLength(0);
  });

  it('merges divergent tombstones by generation then deletion time', () => {
    const base = { kind: 'guide', id: 'one', lastDigest: digest('a') };
    const merged = mergePortableTombstones(
      [{ ...base, generation: 2, deletedAt: '2026-09-17T10:00:00.000Z' }],
      [{ ...base, generation: 3, deletedAt: '2026-09-16T10:00:00.000Z' }],
    );
    expect(merged[0]?.generation).toBe(3);
  });

  it.each([
    ['unchanged', state('a'), state('a'), state('a')],
    ['local-only-change', state('a'), state('b'), state('a')],
    ['filesystem-only-change', state('a'), state('a'), state('b')],
    ['concurrent-change', state('a'), state('b'), state('c')],
    ['rename', state('a'), state('a'), state('a', 'guides/type/renamed.md')],
    ['delete', state('a'), null, state('a')],
  ] as const)('classifies %s', (expected, base, local, filesystem) => {
    expect(reconcilePortableResource({ base, local, filesystem }).classification).toBe(expected);
  });

  it('suppresses exactly one matching watcher echo', () => {
    const checkpoint = new PortableProjectionCheckpoint();
    checkpoint.record('agents.md', digest('a'));
    expect(checkpoint.consumeIfOwnWrite('agents.md', digest('b'))).toBe(false);
    expect(checkpoint.consumeIfOwnWrite('agents.md', digest('a'))).toBe(true);
    expect(checkpoint.consumeIfOwnWrite('agents.md', digest('a'))).toBe(false);
  });
});
