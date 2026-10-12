import { describe, expect, it } from 'bun:test';
import { projectHasGitWorkspace, repositoryFolderLabel } from '@/client/lilka/features/projects/projectGitWorkspace';

describe('projectGitWorkspace', () => {
  it('detects Git workspaces from repositories and workspace kind', () => {
    expect(projectHasGitWorkspace({ gitRepositories: ['/repo/a'], workspaceKind: 'repository_container' })).toBe(true);
    expect(projectHasGitWorkspace({ gitRepositories: [], workspaceKind: 'repository_container' })).toBe(true);
    expect(projectHasGitWorkspace({ gitRepositories: [], workspaceKind: 'single_repository' })).toBe(true);
    expect(projectHasGitWorkspace({ gitRepositories: [], workspaceKind: 'plain_folder' })).toBe(false);
  });

  it('labels nested repository folders for selectors', () => {
    expect(repositoryFolderLabel('api')).toBe('api');
    expect(repositoryFolderLabel('.')).toBe('.');
  });
});
