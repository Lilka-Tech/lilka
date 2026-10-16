import { describe, expect, it } from 'bun:test';
import {
  projectHasGitWorkspace,
  repositoryFolderLabel,
  resolveWorkspaceRepository,
  workspaceNeedsRepositoryPicker,
  workspaceRepositoryFolderLabel,
} from '@/client/lilka/features/projects/projectGitWorkspace';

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

  it('keeps folder context and repository selection for a single nested repository', () => {
    const nested = [{ repositoryRelativePath: 'apps/api' }];
    expect(workspaceRepositoryFolderLabel(nested)).toBe('apps/api');
    expect(workspaceNeedsRepositoryPicker(nested)).toBe(true);
    expect(workspaceRepositoryFolderLabel([{ repositoryRelativePath: '.' }])).toBe('');
    expect(workspaceNeedsRepositoryPicker([{ repositoryRelativePath: '.' }])).toBe(false);
    expect(workspaceNeedsRepositoryPicker([{ repositoryRelativePath: '.' }, ...nested])).toBe(true);
  });

  it('resolves a shared active repository and falls back safely for another project', () => {
    const api = { repositoryPath: '/project/api', repositoryRelativePath: 'api' };
    const web = { repositoryPath: '/project/web', repositoryRelativePath: 'web' };
    expect(resolveWorkspaceRepository([api, web], null)).toBe(api);
    expect(resolveWorkspaceRepository([api, web], web.repositoryPath)).toBe(web);
    expect(resolveWorkspaceRepository([api, web], '/another/project')).toBe(api);
    expect(resolveWorkspaceRepository([], web.repositoryPath)).toBeNull();
  });
});
