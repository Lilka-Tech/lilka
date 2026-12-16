import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { execFile } from 'node:child_process';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { promisify } from 'node:util';
import { ProjectWorkspacePolicyService } from '@/server/lilka/projects/domain/services/project-workspace-policy.service';
import { ProjectRouter } from '@/server/lilka/projects/inbound/routers/project.router';
import { invalidateGitRepositoryDiscoveryCache } from '@/server/shared/helpers/git-workspace.helper';

const exec = promisify(execFile);

it('returns no Git repository after the configured repository disappears, without losing project data', async () => {
  const root = await realpath(await mkdtemp(tmpdir() + '/lilka-response-git-'));
  const project = { id: 'qa', name: 'Kept project', localFolderPath: root, createdAt: new Date(), updatedAt: new Date() };
  const router = Object.assign(Object.create(ProjectRouter.prototype), {
    logger: { debug() {}, warn() {} },
    queryProjectByIdUseCase: { execute: async () => [{ project, conversationIds: ['kept-conversation'] }, null] },
    projectWorkspacePolicy: new ProjectWorkspacePolicyService(),
  });
  try {
    await exec('git', ['init', '-q', root]);
    expect((await router.queryProjectById({ id: project.id })).workspaceKind).toBe('single_repository');
    await rm(root + '/.git', { recursive: true });
    await invalidateGitRepositoryDiscoveryCache(root);
    const result = await router.queryProjectById({ id: project.id });
    expect(result.gitRepositories).toEqual([]);
    expect(result.workspaceKind).toBe('plain_folder');
    expect(result.localFolderPath).toBe(root);
    expect(result.conversationIds).toEqual(['kept-conversation']);
    await exec('git', ['init', '-q', root]);
    await invalidateGitRepositoryDiscoveryCache(root);
    expect((await router.queryProjectById({ id: project.id })).gitRepositories).toEqual([root]);
  } finally {
    await invalidateGitRepositoryDiscoveryCache(root);
    await rm(root, { recursive: true, force: true });
  }
});

it('degrades a legacy home-folder project to unconfigured without running Git inspection on homedir', async () => {
  let warnings = 0;
  const project = { id: 'home', name: 'Renamed home', localFolderPath: homedir(), createdAt: new Date(), updatedAt: new Date() };
  const router = Object.assign(Object.create(ProjectRouter.prototype), {
    logger: {
      debug() {},
      warn() {
        warnings++;
      },
    },
    queryProjectByIdUseCase: { execute: async () => [{ project, conversationIds: [] }, null] },
    projectWorkspacePolicy: new ProjectWorkspacePolicyService(),
  });
  const result = await router.queryProjectById({ id: project.id });
  expect(result.workspaceKind).toBe('unconfigured');
  expect(result.gitRepositories).toEqual([]);
  expect(warnings).toBe(1);
});
