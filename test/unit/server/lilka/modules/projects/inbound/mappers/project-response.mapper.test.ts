import { describe, expect, it } from 'bun:test';
import { homedir } from 'node:os';
import { toProjectListItemResponse } from '@/server/lilka/projects/inbound/mappers/project-response.mapper';
import { GitWorkspaceKind } from '@/server/shared/helpers/git-workspace.helper';

const project = {
  id: 'project-1',
  name: 'Workspace',
  localFolderPath: '/workspace',
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
} as any;

describe('project response mapper workspace metadata', () => {
  it('enables conversation changes for repository containers', () => {
    const response = toProjectListItemResponse(project, {
      root: '/workspace',
      kind: GitWorkspaceKind.RepositoryContainer,
      repositories: ['/workspace/api', '/workspace/web'],
    });

    expect(response.workspaceKind).toBe('repository_container');
    expect(response.gitRepositories).toEqual(['/workspace/api', '/workspace/web']);
    expect(response.supportsConversationChanges).toBe(true);
  });

  it('keeps conversation changes enabled for a canonical single repository', () => {
    const response = toProjectListItemResponse(project, {
      root: '/workspace',
      kind: GitWorkspaceKind.SingleRepository,
      repositories: ['/workspace'],
    });

    expect(response.supportsConversationChanges).toBe(true);
  });

  it('does not enable Git features for projects without a local folder', () => {
    const response = toProjectListItemResponse({ ...project, localFolderPath: null });

    expect(response.workspaceKind).toBe('unconfigured');
    expect(response.gitRepositories).toEqual([]);
    expect(response.supportsConversationChanges).toBe(false);
  });

  it('does not enable Git workspace features for the default home project', () => {
    const response = toProjectListItemResponse(
      { ...project, localFolderPath: homedir(), name: 'caleul' },
      { root: homedir(), kind: GitWorkspaceKind.Home, repositories: [] },
    );

    expect(response.workspaceKind).toBe('home');
    expect(response.gitRepositories).toEqual([]);
    expect(response.supportsConversationChanges).toBe(false);
  });
});
