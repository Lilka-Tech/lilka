import { describe, expect, it } from 'bun:test';
import { mergeProjectSnapshots } from '@/client/lilka/features/projects/sync/mergeProjectSnapshots';
import { EMPTY_PROJECT_SNAPSHOT } from '@/server/shared/schemas/project-snapshot.schema';

describe('mergeProjectSnapshots', () => {
  it('merges memory entries by ref using last-write-wins', () => {
    const local = {
      ...EMPTY_PROJECT_SNAPSHOT,
      memories: {
        entries: [
          {
            ref: 'memory:local-1',
            title: 'Local',
            content: 'local content',
            active: true,
            updatedAt: '2026-01-02T10:00:00.000Z',
          },
        ],
        scopeSetting: null,
      },
    };

    const remote = {
      ...EMPTY_PROJECT_SNAPSHOT,
      memories: {
        entries: [
          {
            ref: 'memory:local-1',
            title: 'Remote',
            content: 'remote content',
            active: true,
            updatedAt: '2026-01-03T10:00:00.000Z',
          },
        ],
        scopeSetting: null,
      },
    };

    const { merged, conflicts } = mergeProjectSnapshots(local, remote);
    expect(conflicts).toHaveLength(0);
    expect(merged.memories.entries[0]?.title).toBe('Remote');
  });

  it('reports meta conflicts when name differs', () => {
    const local = { ...EMPTY_PROJECT_SNAPSHOT, meta: { ...EMPTY_PROJECT_SNAPSHOT.meta, name: 'Local name' } };
    const remote = { ...EMPTY_PROJECT_SNAPSHOT, meta: { ...EMPTY_PROJECT_SNAPSHOT.meta, name: 'Remote name' } };

    const { conflicts } = mergeProjectSnapshots(local, remote);
    expect(conflicts.some((conflict) => conflict.section === 'meta' && conflict.key === 'name')).toBe(true);
  });

  it('merges portable workspace aggregates by ref', () => {
    const local = structuredClone(EMPTY_PROJECT_SNAPSHOT);
    const remote = structuredClone(EMPTY_PROJECT_SNAPSHOT);
    local.workspaces.bundles.push({ ref: 'bundle:local', status: 'active', schemaVersion: 1 });
    remote.workspaces.bundles.push({ ref: 'bundle:remote', status: 'degraded', schemaVersion: 1 });

    const { merged } = mergeProjectSnapshots(local, remote);

    expect(merged.workspaces.bundles.map((bundle) => bundle.ref).sort()).toEqual(['bundle:local', 'bundle:remote']);
  });

  it('merges gitOrigins by ref preferring remote entries', () => {
    const local = {
      ...EMPTY_PROJECT_SNAPSHOT,
      meta: {
        ...EMPTY_PROJECT_SNAPSHOT.meta,
        gitOrigins: [
          {
            ref: 'git-origin:shared',
            name: 'local-name',
            remoteUrl: 'https://github.com/org/local.git',
            source: 'manual' as const,
          },
        ],
      },
    };
    const remote = {
      ...EMPTY_PROJECT_SNAPSHOT,
      meta: {
        ...EMPTY_PROJECT_SNAPSHOT.meta,
        gitOrigins: [
          {
            ref: 'git-origin:shared',
            name: 'remote-name',
            remoteUrl: 'https://github.com/org/remote.git',
            source: 'auto' as const,
          },
          {
            ref: 'git-origin:only-remote',
            name: 'extra',
            remoteUrl: 'https://github.com/org/extra.git',
            source: 'auto' as const,
          },
        ],
      },
    };

    const { merged } = mergeProjectSnapshots(local, remote);
    expect(merged.meta.gitOrigins).toHaveLength(2);
    expect(merged.meta.gitOrigins.find((origin) => origin.ref === 'git-origin:shared')?.name).toBe('remote-name');
  });
});
