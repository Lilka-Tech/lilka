import { describe, expect, it } from 'bun:test';
import {
  buildConflictEditTargets,
  buildSingleScopeCompareTargets,
  resolvePathConflictViewMode,
  versionsStillConflict,
} from '@/client/lilka/features/code/utils/pathConflictState';
import type { ProjectFileOverlayEntry } from '@/client/lilka/features/code/utils/projectFileOverlay';

const projectRoot = '/Users/dev/project';

function makeEntry(scopeId: string, conversationSuffix: string): ProjectFileOverlayEntry {
  return {
    scopeId,
    scopeLabel: `Chat ${conversationSuffix}`,
    ownerKind: 'agent_run',
    normalizedPath: 'test.c',
    displayAbsolutePath: `${projectRoot}/test.c`,
    worktreeAbsolutePath: `/wt/${scopeId}/test.c`,
    status: 'added',
    readOnly: false,
  };
}

describe('pathConflictState', () => {
  it('includes repository target while the repository probe is still pending', () => {
    const targets = buildConflictEditTargets(
      {
        normalizedPath: 'test.c',
        entries: [makeEntry('scope-a', 'aaaa'), makeEntry('scope-b', 'bbbb')],
      },
      projectRoot,
      true,
    );
    expect(targets[0]?.kind).toBe('repository');
  });

  it('puts repository target first when the original file exists', () => {
    const targets = buildConflictEditTargets(
      {
        normalizedPath: 'test.c',
        entries: [makeEntry('scope-a', 'aaaa'), makeEntry('scope-b', 'bbbb')],
      },
      projectRoot,
      true,
    );
    expect(targets.map((target) => target.id)).toEqual(['__repository__', 'scope-a', 'scope-b']);
    expect(targets[0]?.kind).toBe('repository');
  });

  it('stays split when the repository version is unavailable', () => {
    expect(
      resolvePathConflictViewMode({
        repositoryContent: null,
        workspaceContents: ['same', 'same'],
      }),
    ).toBe('split');
  });

  it('switches to merged view when repository and workspaces converge', () => {
    expect(
      resolvePathConflictViewMode({
        repositoryContent: 'same',
        workspaceContents: ['same', 'same'],
      }),
    ).toBe('merged');
    expect(
      resolvePathConflictViewMode({
        repositoryContent: 'repo',
        workspaceContents: ['chat-a', 'chat-b'],
      }),
    ).toBe('split');
  });

  it('detects lingering content conflicts', () => {
    expect(versionsStillConflict(['a', 'a'])).toBe(false);
    expect(versionsStillConflict(['a', 'b'])).toBe(true);
  });

  it('adds repository target to single-scope compare when the original exists', () => {
    const targets = buildSingleScopeCompareTargets(makeEntry('scope-a', 'aaaa'), projectRoot, true, new Map(), `${projectRoot}/test.c`);
    expect(targets.map((target) => target.id)).toEqual(['__repository__', 'scope-a']);
  });

  it('keeps single workspace target when repository probe misses', () => {
    const targets = buildSingleScopeCompareTargets(makeEntry('scope-a', 'aaaa'), projectRoot, false);
    expect(targets).toHaveLength(1);
    expect(targets[0]?.kind).toBe('workspace');
  });
});
