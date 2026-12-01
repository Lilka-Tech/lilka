import { describe, expect, it } from 'bun:test';
import { prefixGitPaths, prefixGitStatusEntries } from '@/server/lilka/projects/git-status/domain/helpers/git-workspace-status.helper';

describe('git-workspace-status.helper', () => {
  it('keeps paths unchanged when the repo root matches the workspace root', () => {
    expect(prefixGitPaths('/workspace/repo', '/workspace/repo', ['src/app.ts', 'dist/'])).toEqual(['src/app.ts', 'dist/']);
    expect(
      prefixGitStatusEntries('/workspace/repo', '/workspace/repo', [
        {
          path: 'src/app.ts',
          indexStatus: ' ',
          workStatus: 'M',
          staged: false,
          unstaged: true,
          ignored: false,
        },
      ]),
    ).toEqual([
      {
        path: 'src/app.ts',
        indexStatus: ' ',
        workStatus: 'M',
        staged: false,
        unstaged: true,
        ignored: false,
      },
    ]);
  });

  it('prefixes nested repository paths relative to the workspace root', () => {
    expect(prefixGitPaths('/workspace', '/workspace/services/api', ['node_modules/', '.env.local'])).toEqual([
      'services/api/node_modules/',
      'services/api/.env.local',
    ]);
    expect(
      prefixGitStatusEntries('/workspace', '/workspace/services/api', [
        {
          path: 'src/app.ts',
          originalPath: 'src/old.ts',
          indexStatus: 'R',
          workStatus: ' ',
          staged: true,
          unstaged: false,
          ignored: false,
        },
      ]),
    ).toEqual([
      {
        path: 'services/api/src/app.ts',
        originalPath: 'services/api/src/old.ts',
        indexStatus: 'R',
        workStatus: ' ',
        staged: true,
        unstaged: false,
        ignored: false,
      },
    ]);
  });
});
