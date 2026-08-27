import { describe, expect, test } from 'bun:test';
import {
  dedupeScopesByOwner,
  filterActionablePendingScopes,
  formatScopeOriginLabel,
  isActionablePendingScope,
} from '@/client/lilka/features/code/utils/coworkPendingScopes';
import type { ProjectScopeSummary } from '@/client/lilka/features/code/utils/projectFileOverlay';

function makeScope(partial: Partial<ProjectScopeSummary> & Pick<ProjectScopeSummary, 'id' | 'status'>): ProjectScopeSummary {
  return {
    label: 'General opencode',
    readOnly: false,
    pendingFeedback: false,
    workspacePath: '/wt/a',
    owner: { kind: 'agent_run', agentId: 'a1', conversationId: 'conv-1', generationRunId: 'run-1' },
    repositories: [],
    changedFiles: [],
    fileCount: 0,
    ...partial,
  };
}

describe('coworkPendingScopes', () => {
  test('hides empty failed workspaces from Cowork panels', () => {
    const failedEmpty = makeScope({ id: 's1', status: 'failed', fileCount: 0 });
    expect(isActionablePendingScope(failedEmpty)).toBe(false);
  });

  test('keeps scopes with files but hides integrated scopes even with residual diff metadata', () => {
    const withFiles = makeScope({ id: 's3', status: 'failed', fileCount: 2 });
    const integratedWithFiles = makeScope({
      id: 's4',
      status: 'quiescent',
      fileCount: 3,
      integratedAt: '2026-08-24T12:00:00.000Z',
    });
    expect(isActionablePendingScope(withFiles)).toBe(true);
    expect(isActionablePendingScope(integratedWithFiles)).toBe(false);
  });

  test('filterActionablePendingScopes uses overlay counts as fallback', () => {
    const scopes = [makeScope({ id: 's1', status: 'failed', fileCount: 0 }), makeScope({ id: 's2', status: 'review_pending', fileCount: 1 })];
    const filtered = filterActionablePendingScopes(
      scopes,
      new Map([
        ['s1', 0],
        ['s2', 1],
      ]),
    );
    expect(filtered.map((scope) => scope.id)).toEqual(['s2']);
  });

  test('formatScopeOriginLabel distinguishes chat and task owners', () => {
    expect(formatScopeOriginLabel(makeScope({ id: 's1', status: 'active' }))).toMatch(/^Chat · conv-1/);
    expect(
      formatScopeOriginLabel({
        ...makeScope({ id: 's2', status: 'active' }),
        owner: { kind: 'agency_task', taskId: 'task-abcdef12' },
      }),
    ).toBe('Task · task-abc');
  });

  test('dedupeScopesByOwner keeps one workspace per chat', () => {
    const duplicateA = makeScope({
      id: 'scope-a',
      status: 'quiescent',
      fileCount: 2,
      lastMeaningfulActivityAt: '2026-01-02T00:00:00.000Z',
    });
    const duplicateB = makeScope({
      id: 'scope-b',
      status: 'quiescent',
      fileCount: 1,
      lastMeaningfulActivityAt: '2026-01-01T00:00:00.000Z',
    });
    const otherChat = makeScope({
      id: 'scope-c',
      status: 'review_pending',
      owner: { kind: 'agent_run', agentId: 'a1', conversationId: 'conv-2', generationRunId: 'run-2' },
      pendingFeedback: true,
      lastMeaningfulActivityAt: '2026-01-03T00:00:00.000Z',
    });

    expect(dedupeScopesByOwner([duplicateA, duplicateB, otherChat]).map((scope) => scope.id)).toEqual(['scope-c', 'scope-a']);
  });
});
