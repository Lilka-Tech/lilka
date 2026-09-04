import { describe, expect, it } from 'bun:test';
import {
  resolveCodeExplorerRoot,
  resolveProjectFolderPath,
  resolveTerminalWorktreePath,
} from '@/client/lilka/features/code/utils/resolveTerminalWorktreePath';

describe('resolveProjectFolderPath', () => {
  it('uses the configured project folder when a repository lives inside it', () => {
    expect(
      resolveProjectFolderPath({
        preferredWorktreePath: '/projects/caleul-dev/postiz',
        projectFolderPath: '/projects/caleul-dev',
        repositories: [
          {
            repositoryPath: '/projects/caleul-dev/postiz',
            worktrees: [{ worktreePath: '/projects/caleul-dev/postiz', isMain: true, branch: 'main' }],
          },
        ],
      }),
    ).toBe('/projects/caleul-dev');
  });

  it('uses the configured project folder for multi-repository workspaces', () => {
    expect(
      resolveProjectFolderPath({
        preferredWorktreePath: '/projects/app/postiz',
        projectFolderPath: '/projects/app',
        repositories: [
          {
            repositoryPath: '/projects/app/postiz',
            worktrees: [{ worktreePath: '/projects/app/postiz', isMain: true, branch: 'main' }],
          },
          {
            repositoryPath: '/projects/app/api',
            worktrees: [{ worktreePath: '/projects/app/api', isMain: true, branch: 'main' }],
          },
        ],
      }),
    ).toBe('/projects/app');
  });

  it('keeps the repository root for single-repository projects', () => {
    expect(
      resolveProjectFolderPath({
        preferredWorktreePath: '/projects/app',
        projectFolderPath: '/projects/app',
        repositories: [
          {
            repositoryPath: '/projects/app',
            worktrees: [{ worktreePath: '/projects/app', isMain: true, branch: 'main' }],
          },
        ],
      }),
    ).toBe('/projects/app');
  });
});

describe('resolveCodeExplorerRoot', () => {
  it('matches the shared project folder resolver', () => {
    const input = {
      preferredWorktreePath: '/projects/caleul-dev/postiz',
      projectFolderPath: '/projects/caleul-dev',
      repositories: [
        {
          repositoryPath: '/projects/caleul-dev/postiz',
          worktrees: [{ worktreePath: '/projects/caleul-dev/postiz', isMain: true, branch: 'main' }],
        },
      ],
    };
    expect(resolveCodeExplorerRoot(input)).toBe(resolveProjectFolderPath(input));
  });
});

describe('resolveTerminalWorktreePath', () => {
  it('delegates to resolveProjectFolderPath', () => {
    const input = {
      preferredWorktreePath: '/projects/app',
      projectFolderPath: '/projects/app',
      repositories: [
        {
          repositoryPath: '/projects/app',
          worktrees: [{ worktreePath: '/projects/app', isMain: true, branch: 'main' }],
        },
      ],
    };
    expect(resolveTerminalWorktreePath(input)).toBe(resolveProjectFolderPath(input));
  });
});
