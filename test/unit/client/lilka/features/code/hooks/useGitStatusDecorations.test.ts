import { describe, expect, it } from 'bun:test';
import { createGitStatusDecorationSnapshot } from '@/client/lilka/features/code/hooks/useGitStatusDecorations';

describe('createGitStatusDecorationSnapshot', () => {
  it('marks changed parent folders without propagating ignored paths as changes', () => {
    const snapshot = createGitStatusDecorationSnapshot(
      '/repo',
      [
        {
          path: 'src/features/app.ts',
          indexStatus: ' ',
          workStatus: 'M',
          staged: false,
          unstaged: true,
          ignored: false,
        },
        {
          path: 'dist/',
          indexStatus: '!',
          workStatus: '!',
          staged: false,
          unstaged: false,
          ignored: true,
        },
      ],
      ['coverage/'],
      { hideConfiguredFiles: false, rootPath: '/repo' },
    );

    expect(snapshot.statusForPath('/repo/src/features/app.ts', false)?.kind).toBe('modified');
    expect(snapshot.statusForPath('/repo/src', true)?.kind).toBe('modified');
    expect(snapshot.statusForPath('/repo/src/features', true)?.kind).toBe('modified');
    expect(snapshot.statusForPath('/repo/dist', true)?.kind).toBe('ignored');
    expect(snapshot.statusForPath('/repo/coverage/report.html', false)?.kind).toBe('ignored');
    expect(snapshot.statusForPath('/repo', true)).toBeNull();
  });

  it('creates consumable virtual deleted children for existing parents', () => {
    const snapshot = createGitStatusDecorationSnapshot(
      '/repo',
      [
        {
          path: 'src/removed.ts',
          indexStatus: ' ',
          workStatus: 'D',
          staged: false,
          unstaged: true,
          ignored: false,
        },
      ],
      [],
      { hideConfiguredFiles: false, rootPath: '/repo' },
    );

    expect(snapshot.deletedChildrenForPath('/repo/src')).toEqual([
      {
        name: 'removed.ts',
        path: '/repo/src/removed.ts',
        isDirectory: false,
      },
    ]);
    expect(snapshot.statusForPath('/repo/src', true)?.kind).toBe('modified');
  });

  it('treats ignored paths emitted by wildcard .gitignore rules as ignored decorations', () => {
    const snapshot = createGitStatusDecorationSnapshot('/repo', [], ['logs/app.log', 'debug.log', 'cache/'], {
      hideConfiguredFiles: false,
      rootPath: '/repo',
    });

    expect(snapshot.isGitIgnoredPath('/repo/logs/app.log')).toBe(true);
    expect(snapshot.statusForPath('/repo/logs/app.log', false)?.kind).toBe('ignored');
    expect(snapshot.isGitIgnoredPath('/repo/debug.log')).toBe(true);
    expect(snapshot.statusForPath('/repo/cache/data.json', false)?.kind).toBe('ignored');
    expect(snapshot.statusForPath('/repo/logs', true)).toBeNull();
  });

  it('matches common ignored path forms emitted by git and leaves negated omissions visible', () => {
    const snapshot = createGitStatusDecorationSnapshot(
      '/repo',
      [
        {
          path: 'dist/app.js',
          indexStatus: '!',
          workStatus: '!',
          staged: false,
          unstaged: false,
          ignored: true,
        },
      ],
      ['node_modules/', '.env.local', 'debug.log', 'coverage/', 'build/app.js.map', 'build/deep/'],
      { hideConfiguredFiles: false, rootPath: '/repo' },
    );

    expect(snapshot.isGitIgnoredPath('/repo/node_modules/react/index.js')).toBe(true);
    expect(snapshot.isGitIgnoredPath('/repo/dist/app.js')).toBe(true);
    expect(snapshot.isGitIgnoredPath('/repo/.env.local')).toBe(true);
    expect(snapshot.isGitIgnoredPath('/repo/debug.log')).toBe(true);
    expect(snapshot.isGitIgnoredPath('/repo/coverage/lcov.info')).toBe(true);
    expect(snapshot.isGitIgnoredPath('/repo/build/app.js.map')).toBe(true);
    expect(snapshot.isGitIgnoredPath('/repo/build/deep/app.js.map')).toBe(true);
    expect(snapshot.isGitIgnoredPath('/repo/dist/keep.js')).toBe(false);
    expect(snapshot.isGitIgnoredPath('/repo/important.log')).toBe(false);
  });

  it('prioritizes visible git decorations on folders while preserving exact file statuses', () => {
    const snapshot = createGitStatusDecorationSnapshot(
      '/repo',
      [
        {
          path: 'src/new.ts',
          indexStatus: 'A',
          workStatus: ' ',
          staged: true,
          unstaged: false,
          ignored: false,
        },
        {
          path: 'src/renamed.ts',
          originalPath: 'src/old.ts',
          indexStatus: 'R',
          workStatus: ' ',
          staged: true,
          unstaged: false,
          ignored: false,
        },
        {
          path: 'src/removed.ts',
          indexStatus: ' ',
          workStatus: 'D',
          staged: false,
          unstaged: true,
          ignored: false,
        },
        {
          path: 'scratch.txt',
          indexStatus: '?',
          workStatus: '?',
          staged: false,
          unstaged: true,
          ignored: false,
        },
      ],
      [],
      { hideConfiguredFiles: false, rootPath: '/repo' },
    );

    expect(snapshot.statusForPath('/repo/src/new.ts', false)?.kind).toBe('added');
    expect(snapshot.statusForPath('/repo/src/renamed.ts', false)?.kind).toBe('renamed');
    expect(snapshot.statusForPath('/repo/src/removed.ts', false)?.kind).toBe('deleted');
    expect(snapshot.statusForPath('/repo/scratch.txt', false)?.kind).toBe('untracked');
    expect(snapshot.statusForPath('/repo/src', true)?.kind).toBe('renamed');
  });

  it('marks staged entries distinctly and decorates dirty folders from the repository root', () => {
    const snapshot = createGitStatusDecorationSnapshot(
      '/repo',
      [
        {
          path: 'src/app.ts',
          indexStatus: 'M',
          workStatus: ' ',
          staged: true,
          unstaged: false,
          ignored: false,
        },
      ],
      [],
      { hideConfiguredFiles: false, rootPath: '/repo' },
    );

    expect(snapshot.statusForPath('/repo/src/app.ts', false)?.kind).toBe('staged');
    expect(snapshot.statusForPath('/repo/src', true)?.kind).toBe('staged');
  });

  it('matches ignored paths and dirty folders when the workspace root uses a home alias', () => {
    const snapshot = createGitStatusDecorationSnapshot(
      '~/workspace/repo',
      [
        {
          path: 'src/app.ts',
          indexStatus: ' ',
          workStatus: 'M',
          staged: false,
          unstaged: true,
          ignored: false,
        },
        {
          path: 'src/new-file.ts',
          indexStatus: '?',
          workStatus: '?',
          staged: false,
          unstaged: true,
          ignored: false,
        },
        {
          path: 'src/removed.ts',
          indexStatus: ' ',
          workStatus: 'D',
          staged: false,
          unstaged: true,
          ignored: false,
        },
      ],
      ['dist/', 'node_modules/', '.env.local', 'debug.log'],
      { hideConfiguredFiles: false, rootPath: '~/workspace/repo' },
    );

    expect(snapshot.statusForPath('~/workspace/repo/src/app.ts', false)?.kind).toBe('modified');
    expect(snapshot.statusForPath('~/workspace/repo/src/new-file.ts', false)?.kind).toBe('untracked');
    expect(snapshot.statusForPath('~/workspace/repo/src', true)?.kind).toBe('untracked');
    expect(snapshot.deletedChildrenForPath('~/workspace/repo/src')).toEqual([
      {
        name: 'removed.ts',
        path: '~/workspace/repo/src/removed.ts',
        isDirectory: false,
      },
    ]);
    expect(snapshot.isGitIgnoredPath('~/workspace/repo/dist/app.js')).toBe(true);
    expect(snapshot.isGitIgnoredPath('~/workspace/repo/node_modules/pkg/index.js')).toBe(true);
    expect(snapshot.isGitIgnoredPath('~/workspace/repo/.env.local')).toBe(true);
    expect(snapshot.isGitIgnoredPath('~/workspace/repo/debug.log')).toBe(true);
  });
});
