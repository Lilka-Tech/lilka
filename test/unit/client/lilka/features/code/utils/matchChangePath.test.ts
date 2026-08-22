import { describe, expect, test } from 'bun:test';
import { changeMatchesPath } from '@/client/lilka/features/code/utils/matchChangePath';
import type { FileChangeEntry } from '@/server/lilka/conversation-changes/domain/types/file-change.types';

function makeChange(partial: Partial<FileChangeEntry> & Pick<FileChangeEntry, 'path'>): FileChangeEntry {
  return {
    repositoryId: 'repo-1',
    repositoryRelativePath: '.',
    workspaceRelativePath: partial.path,
    status: 'modified',
    hunks: [],
    ...partial,
  };
}

describe('changeMatchesPath', () => {
  test('matches by workspace-relative path', () => {
    const change = makeChange({ path: 'src/foo.ts', workspaceRelativePath: 'src/foo.ts' });
    expect(changeMatchesPath(change, 'src/foo.ts')).toBe(true);
  });

  test('matches joined repository path', () => {
    const change = makeChange({
      path: 'foo.ts',
      repositoryRelativePath: 'packages/app',
      workspaceRelativePath: 'packages/app/foo.ts',
    });
    expect(changeMatchesPath(change, 'packages/app/foo.ts')).toBe(true);
  });

  test('does not match unrelated paths', () => {
    const change = makeChange({ path: 'src/bar.ts' });
    expect(changeMatchesPath(change, 'src/foo.ts')).toBe(false);
  });
});
