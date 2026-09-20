import { describe, expect, it } from 'bun:test';
import { applyConflictResolutions, mergeProjectSnapshots } from '@/client/lilka/features/projects/sync/mergeProjectSnapshots';
import { EMPTY_PROJECT_SNAPSHOT } from '@/server/shared/schemas/project-snapshot.schema';

describe('mergeProjectSnapshots', () => {
  it('preserves session hooks and applies an explicit local conflict resolution', () => {
    const hook = {
      event: 'SessionStart' as const,
      kind: 'native' as const,
      nativeKey: 'codex.session-start',
      name: 'Session',
      description: '',
      enabled: true,
      handlers: [],
      sortOrder: 0,
    };
    const local = { ...EMPTY_PROJECT_SNAPSHOT, harness: { ...EMPTY_PROJECT_SNAPSHOT.harness, sessionContextHooks: [hook] } };
    const remote = { ...EMPTY_PROJECT_SNAPSHOT, harness: { ...EMPTY_PROJECT_SNAPSHOT.harness, sessionContextHooks: [{ ...hook, enabled: false }] } };
    const result = mergeProjectSnapshots(local, remote);
    expect(result.conflicts).toHaveLength(1);
    expect(result.merged.harness.sessionContextHooks[0]?.enabled).toBe(false);
    const resolved = applyConflictResolutions(local, remote, result.conflicts, { [result.conflicts[0].key]: 'local' });
    expect(resolved.harness.sessionContextHooks).toEqual([hook]);
    expect(mergeProjectSnapshots(local, EMPTY_PROJECT_SNAPSHOT).merged.harness.sessionContextHooks).toEqual([hook]);
  });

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

it('preserves ACP registry requirements and resolves behavior conflicts by role', () => {
  const local = structuredClone(EMPTY_PROJECT_SNAPSHOT);
  const remote = structuredClone(EMPTY_PROJECT_SNAPSHOT);
  local.harness.behaviors = [{ ref: 'behavior:status', key: 'streaming-status', enabled: true, prompts: { mode: 'fixed' }, agentRef: null }];
  remote.harness.behaviors = [{ ...local.harness.behaviors[0]!, prompts: { mode: 'agent' } }];
  remote.harness.acpProviders = [{ ref: 'acp:cursor', name: 'Cursor', registryId: 'cursor' }];
  const { merged, conflicts } = mergeProjectSnapshots(local, remote);
  expect(merged.harness.acpProviders?.[0]?.registryId).toBe('cursor');
  expect(conflicts.map((entry) => entry.key)).toEqual(['Behavior:streaming-status']);
  const resolved = applyConflictResolutions(local, remote, conflicts, { 'Behavior:streaming-status': 'local' });
  expect(resolved.harness.behaviors).toEqual(local.harness.behaviors);
  expect(resolved.harness.agencies).toHaveLength(0);
});
