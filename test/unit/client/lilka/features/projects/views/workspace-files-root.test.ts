import { expect, it } from 'bun:test';
import { resolveWorkspaceFilesRoot } from '@/client/lilka/features/projects/views/workspace-files-root';

const repositories = [
  {
    repositoryPath: '/project',
    worktrees: [
      { worktreePath: '/project', isMain: true, branch: 'main' },
      { worktreePath: '/managed/task', isMain: false, branch: 'lilka/task-1' },
    ],
  },
];
it('uses the selected catalog checkout for Files and its filesystem boundary', () => {
  expect(
    resolveWorkspaceFilesRoot({
      localFolderPath: '/project',
      repositories,
      selection: { members: [{ repositoryPath: '/project', worktreePath: '/managed/task' }] },
    }),
  ).toEqual({ root: '/managed/task', boundaryRoot: '/managed/task' });
});
it('returns to the configured folder on main and ignores a forged selection absent from the catalog', () => {
  for (const worktreePath of ['/project', '/outside/not-a-checkout'])
    expect(
      resolveWorkspaceFilesRoot({ localFolderPath: '/project', repositories, selection: { members: [{ repositoryPath: '/project', worktreePath }] } }),
    ).toEqual({ root: '/project', boundaryRoot: '/project' });
});
it('preserves the project container on main but selects the requested repository checkout in a composite project', () => {
  const repos = [...repositories, { repositoryPath: '/project/nested', worktrees: [{ worktreePath: '/managed/nested', isMain: false, branch: 'nested' }] }];
  expect(resolveWorkspaceFilesRoot({ localFolderPath: '/project', repositories: repos }).root).toBe('/project');
  expect(
    resolveWorkspaceFilesRoot({
      localFolderPath: '/project',
      repositories: repos,
      requestedRepositoryPath: '/project/nested',
      selection: { members: [{ repositoryPath: '/project/nested', worktreePath: '/managed/nested' }] },
    }),
  ).toEqual({ root: '/managed/nested', boundaryRoot: '/managed/nested' });
});
