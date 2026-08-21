import { describe, expect, it } from 'bun:test';
import { selectConversationChangesSource } from '@/client/lilka/features/chat/hooks/useConversationChanges';

describe('conversation changes source selection', () => {
  it('falls back entirely to legacy changes when no change scope exists', () => {
    const legacy = {
      changes: [{ path: 'legacy.ts', status: 'modified' as const, hunks: [] }],
      revisionId: 'legacy-revision',
      diffVersion: 'legacy-diff',
    };

    expect(selectConversationChangesSource(false, null, legacy)).toEqual({
      changes: legacy.changes,
      revisionId: 'legacy-revision',
      diffVersion: 'legacy-diff',
    });
  });

  it('does not mix a legacy primary revision with a composite scope snapshot', () => {
    const scope = { changes: [{ path: 'web.ts', repositoryId: 'repo-web', status: 'modified' as const, hunks: [] }], snapshotId: 'aggregate-snapshot' };
    const legacy = { changes: [], revisionId: 'primary-revision', diffVersion: 'primary-diff' };

    expect(selectConversationChangesSource(true, scope, legacy)).toEqual({
      changes: scope.changes,
      revisionId: 'aggregate-snapshot',
      diffVersion: 'aggregate-snapshot',
    });
  });
});
