import { describe, expect, test } from 'bun:test';
import {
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

  test('keeps review_pending and scopes with files', () => {
    const review = makeScope({ id: 's2', status: 'review_pending', fileCount: 0, pendingFeedback: true });
    const withFiles = makeScope({ id: 's3', status: 'failed', fileCount: 2 });
    expect(isActionablePendingScope(review)).toBe(true);
    expect(isActionablePendingScope(withFiles)).toBe(true);
  });

  test('filterActionablePendingScopes uses overlay counts as fallback', () => {
    const scopes = [
      makeScope({ id: 's1', status: 'failed', fileCount: 0 }),
      makeScope({ id: 's2', status: 'review_pending', fileCount: 1 }),
    ];
    const filtered = filterActionablePendingScopes(scopes, new Map([['s1', 0], ['s2', 1]]));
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
});
