import { describe, expect, it } from 'bun:test';
import {
  buildOverlayEntries,
  countUniqueOverlayPaths,
  detectPathConflicts,
  mergeOverlayIntoFileTree,
  normalizedPathFromAbsolute,
  overlayEntriesForNormalizedPath,
  type ProjectScopeSummary,
  resolveOpenTarget,
  resolveScopesForPathDiff,
} from '@/client/lilka/features/code/utils/projectFileOverlay';

describe('projectFileOverlay', () => {
  const projectRoot = '/Users/dev/project';

  it('builds overlay entries for worktree-only files', () => {
    const scopes: ProjectScopeSummary[] = [
      {
        id: 'scope-1',
        label: 'Chat A',
        status: 'active',
        readOnly: false,
        pendingFeedback: false,
        workspacePath: '/Users/dev/project/.lilka-worktrees/chat-a',
        owner: { kind: 'agent_run', agentId: 'a1', conversationId: 'c1', generationRunId: 'g1' },
        repositories: [],
        changedFiles: ['test.html'],
      },
    ];

    const entries = buildOverlayEntries(scopes, projectRoot);
    expect(entries).toHaveLength(1);
    expect(entries[0]?.displayAbsolutePath).toBe('/Users/dev/project/test.html');
    expect(entries[0]?.worktreeAbsolutePath).toBe('/Users/dev/project/.lilka-worktrees/chat-a/test.html');
  });

  it('detects conflicts when two scopes touch the same path', () => {
    const entries = buildOverlayEntries(
      [
        {
          id: 'scope-1',
          label: 'Chat A',
          status: 'active',
          readOnly: false,
          pendingFeedback: false,
          workspacePath: '/wt/a',
          owner: { kind: 'agent_run', agentId: 'a1', conversationId: 'c1', generationRunId: 'g1' },
          repositories: [],
          changedFiles: ['src/index.ts'],
        },
        {
          id: 'scope-2',
          label: 'Chat B',
          status: 'active',
          readOnly: false,
          pendingFeedback: false,
          workspacePath: '/wt/b',
          owner: { kind: 'agent_run', agentId: 'a2', conversationId: 'c2', generationRunId: 'g2' },
          repositories: [],
          changedFiles: ['src/index.ts'],
        },
      ],
      projectRoot,
    );

    const conflicts = detectPathConflicts(entries);
    expect(conflicts.size).toBe(1);
    expect(conflicts.get('src/index.ts')?.entries).toHaveLength(2);
  });

  it('counts unique overlay paths instead of duplicate scope rows', () => {
    const entries = buildOverlayEntries(
      [
        {
          id: 'scope-1',
          label: 'Chat A',
          status: 'active',
          readOnly: false,
          pendingFeedback: false,
          workspacePath: '/wt/a',
          owner: { kind: 'agent_run', agentId: 'a1', conversationId: 'c1', generationRunId: 'g1' },
          repositories: [],
          changedFiles: ['test.c'],
        },
        {
          id: 'scope-2',
          label: 'Chat B',
          status: 'active',
          readOnly: false,
          pendingFeedback: false,
          workspacePath: '/wt/b',
          owner: { kind: 'agent_run', agentId: 'a2', conversationId: 'c2', generationRunId: 'g2' },
          repositories: [],
          changedFiles: ['test.c', 'test.html'],
        },
      ],
      projectRoot,
    );

    expect(entries).toHaveLength(3);
    expect(countUniqueOverlayPaths(entries)).toBe(2);
  });

  it('merges virtual files into the explorer tree', () => {
    const tree = [{ name: 'README.md', path: `${projectRoot}/README.md`, isDirectory: false }];
    const entries = buildOverlayEntries(
      [
        {
          id: 'scope-1',
          label: 'Chat A',
          status: 'active',
          readOnly: false,
          pendingFeedback: false,
          workspacePath: '/wt/a',
          owner: { kind: 'agent_run', agentId: 'a1', conversationId: 'c1', generationRunId: 'g1' },
          repositories: [],
          changedFiles: ['new.html'],
        },
      ],
      projectRoot,
    );

    const merged = mergeOverlayIntoFileTree(tree, entries, projectRoot);
    expect(merged.some((node) => node.path === `${projectRoot}/new.html`)).toBe(true);
  });

  it('resolves open targets from display paths', () => {
    const entries = buildOverlayEntries(
      [
        {
          id: 'scope-1',
          label: 'Chat A',
          status: 'active',
          readOnly: false,
          pendingFeedback: false,
          workspacePath: '/wt/a',
          owner: { kind: 'agent_run', agentId: 'a1', conversationId: 'c1', generationRunId: 'g1' },
          repositories: [],
          changedFiles: ['new.html'],
        },
      ],
      projectRoot,
    );

    const target = resolveOpenTarget(`${projectRoot}/new.html`, projectRoot, entries);
    expect(target?.worktreeAbsolutePath).toBe('/wt/a/new.html');
    expect(target?.scopeId).toBe('scope-1');
  });

  it('returns null for ambiguous conflicts without a preferred scope', () => {
    const entries = buildOverlayEntries(
      [
        {
          id: 'scope-1',
          label: 'Chat A',
          status: 'active',
          readOnly: false,
          pendingFeedback: false,
          workspacePath: '/wt/a',
          owner: { kind: 'agent_run', agentId: 'a1', conversationId: 'c1', generationRunId: 'g1' },
          repositories: [],
          changedFiles: ['src/index.ts'],
        },
        {
          id: 'scope-2',
          label: 'Chat B',
          status: 'active',
          readOnly: false,
          pendingFeedback: false,
          workspacePath: '/wt/b',
          owner: { kind: 'agent_run', agentId: 'a2', conversationId: 'c2', generationRunId: 'g2' },
          repositories: [],
          changedFiles: ['src/index.ts'],
        },
      ],
      projectRoot,
    );

    expect(resolveOpenTarget(`${projectRoot}/src/index.ts`, projectRoot, entries)).toBeNull();
    expect(resolveOpenTarget(`${projectRoot}/src/index.ts`, projectRoot, entries, 'scope-2')?.scopeId).toBe('scope-2');
  });

  it('normalizes absolute display paths for conflict lookup', () => {
    expect(normalizedPathFromAbsolute(`${projectRoot}/src/foo.ts`, projectRoot)).toBe('src/foo.ts');
  });

  it('resolves every touching scope for multi-worktree path diffs', () => {
    const scopes: ProjectScopeSummary[] = [
      {
        id: 'scope-1',
        label: 'Chat A',
        status: 'active',
        readOnly: false,
        pendingFeedback: false,
        workspacePath: '/wt/a',
        owner: { kind: 'agent_run', agentId: 'a1', conversationId: 'c1', generationRunId: 'g1' },
        repositories: [],
        changedFiles: ['src/index.ts'],
      },
      {
        id: 'scope-2',
        label: 'Chat B',
        status: 'active',
        readOnly: false,
        pendingFeedback: false,
        workspacePath: '/wt/b',
        owner: { kind: 'agent_run', agentId: 'a2', conversationId: 'c2', generationRunId: 'g2' },
        repositories: [],
        changedFiles: ['src/index.ts'],
      },
    ];
    const entries = buildOverlayEntries(scopes, projectRoot);
    const pathEntries = overlayEntriesForNormalizedPath(entries, 'src/index.ts');
    const conflict = detectPathConflicts(entries).get('src/index.ts') ?? null;
    const resolved = resolveScopesForPathDiff(conflict, pathEntries, scopes, 'scope-1');
    expect(resolved.map((scope) => scope.id)).toEqual(['scope-1', 'scope-2']);
  });

  it('skips overlay entries for integrated scopes with residual file metadata', () => {
    const scopes = [
      {
        id: 'scope-integrated',
        label: 'Done',
        status: 'quiescent',
        readOnly: false,
        pendingFeedback: false,
        workspacePath: '/wt/a',
        integratedAt: '2026-08-24T12:00:00.000Z',
        owner: { kind: 'agent_run' as const, agentId: 'a1', conversationId: 'conv-1', generationRunId: 'run-1' },
        repositories: [],
        changedFiles: ['src/app.ts'],
      },
    ];
    expect(buildOverlayEntries(scopes, '/project')).toEqual([]);
  });
});
