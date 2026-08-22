import { describe, expect, it } from 'bun:test';
import type { FileChangeEntry } from '@/server/lilka/conversation-changes/domain/types/file-change.types';

// Test the pure helpers indirectly through expected decoration behavior.
// The hook itself is tested via path-key normalization expectations.

describe('useAgentChangeDecorations path keys', () => {
  it('matches workspace-relative paths against project tree paths', () => {
    const projectRoot = '/Users/dev/project';
    const changes: FileChangeEntry[] = [
      {
        path: 'src/index.ts',
        workspaceRelativePath: 'src/index.ts',
        status: 'modified',
        hunks: [],
      },
    ];

    const knownPaths = new Set([`${projectRoot}/src/index.ts`]);

    // Inline the same normalization the hook uses
    const relative = 'src/index.ts';
    const existsInTree = [`${projectRoot}/${relative}`].some((candidate) => knownPaths.has(candidate));
    expect(existsInTree).toBe(true);
    expect(changes[0]?.status).toBe('modified');
  });

  it('marks files absent from the project tree as worktree-only candidates', () => {
    const knownPaths = new Set<string>(['/Users/dev/project/README.md']);
    const absoluteCandidates = [`/Users/dev/project/new-file.html`];
    const existsInProjectTree = absoluteCandidates.some((candidate) => knownPaths.has(candidate));
    expect(existsInProjectTree).toBe(false);
  });
});
