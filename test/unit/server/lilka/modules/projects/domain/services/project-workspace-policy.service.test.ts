import { afterEach, describe, expect, it } from 'bun:test';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { BadRequestException } from '@nestjs/common';
import { ProjectWorkspacePolicyService } from '@/server/lilka/projects/domain/services/project-workspace-policy.service';
import {
  discoverGitRepositories,
  GitWorkspaceKind,
  inspectGitWorkspace,
  invalidateGitRepositoryDiscoveryCache,
} from '@/server/shared/helpers/git-workspace.helper';

const execFileAsync = promisify(execFile);

describe('1.8 — git-workspace.helper & ProjectWorkspacePolicyService headless CLI support', () => {
  const tempDirs: string[] = [];
  const originalPath = process.env.PATH;
  const originalAllowAny = process.env.LILKA_CLI_ALLOW_ANY_WORKSPACE;

  afterEach(async () => {
    if (originalPath === undefined) delete process.env.PATH;
    else process.env.PATH = originalPath;
    if (originalAllowAny === undefined) delete process.env.LILKA_CLI_ALLOW_ANY_WORKSPACE;
    else process.env.LILKA_CLI_ALLOW_ANY_WORKSPACE = originalAllowAny;
    await invalidateGitRepositoryDiscoveryCache();
    for (const dir of tempDirs.splice(0)) {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('treats missing git binary (ENOENT) as PlainFolder on plain folders and in CLI container mode', async () => {
    const plainDir = await mkdtemp(join(tmpdir(), 'lilka-no-git-plain-'));
    const gitDir = await mkdtemp(join(tmpdir(), 'lilka-no-git-repo-'));
    tempDirs.push(plainDir, gitDir);
    await execFileAsync('git', ['init'], { cwd: gitDir });

    const emptyBinDir = await mkdtemp(join(tmpdir(), 'lilka-empty-path-'));
    tempDirs.push(emptyBinDir);
    process.env.PATH = emptyBinDir;
    delete process.env.LILKA_CLI_ALLOW_ANY_WORKSPACE;

    const plainInspection = await inspectGitWorkspace(plainDir, { fresh: true });
    expect(plainInspection).toEqual({
      root: await realpath(plainDir),
      kind: GitWorkspaceKind.PlainFolder,
      repositories: [],
    });

    // Desktop mode still avoids misclassifying a real .git repo as PlainFolder when git cannot start.
    await expect(inspectGitWorkspace(gitDir, { fresh: true })).rejects.toThrow();

    // CLI container mode degrades gracefully to PlainFolder even when .git exists without a git binary.
    process.env.LILKA_CLI_ALLOW_ANY_WORKSPACE = 'true';
    const repoInspection = await inspectGitWorkspace(gitDir, { fresh: true });
    expect(repoInspection).toEqual({
      root: await realpath(gitDir),
      kind: GitWorkspaceKind.PlainFolder,
      repositories: [],
    });

    expect(await discoverGitRepositories(gitDir, { fresh: true })).toEqual([]);
  });

  it('enforces desktop protections ($HOME and git subdirectory rejection) when LILKA_CLI_ALLOW_ANY_WORKSPACE is unset', async () => {
    delete process.env.LILKA_CLI_ALLOW_ANY_WORKSPACE;
    const service = new ProjectWorkspacePolicyService();

    await expect(service.validateAndNormalize(homedir())).rejects.toThrow('reservada ao perfil global');

    const repo = await mkdtemp(join(tmpdir(), 'lilka-policy-repo-'));
    tempDirs.push(repo);
    const subDir = join(repo, 'packages', 'app');
    await mkdir(subDir, { recursive: true });
    await execFileAsync('git', ['init'], { cwd: repo });

    await expect(service.validateAndNormalize(subDir)).rejects.toThrow(await realpath(repo));
  });

  it('allows $HOME and git subdirectories when LILKA_CLI_ALLOW_ANY_WORKSPACE=true', async () => {
    process.env.LILKA_CLI_ALLOW_ANY_WORKSPACE = 'true';
    const service = new ProjectWorkspacePolicyService();

    const normalizedHome = await service.validateAndNormalize(homedir(), { fresh: true });
    expect(normalizedHome).toBe(await realpath(homedir()));

    const repo = await mkdtemp(join(tmpdir(), 'lilka-policy-allow-any-'));
    tempDirs.push(repo);
    const subDir = join(repo, 'nested', 'workdir');
    await mkdir(subDir, { recursive: true });
    await execFileAsync('git', ['init'], { cwd: repo });

    const inspection = await service.validate(subDir, { fresh: true });
    expect(inspection.root).toBe(await realpath(subDir));
    expect(inspection.kind).toBe(GitWorkspaceKind.SingleRepository);
    expect(inspection.repositories).toEqual([await realpath(repo)]);
    expect(await service.validateAndNormalize(subDir, { fresh: true })).toBe(await realpath(subDir));

    await expect(service.validateAndNormalize(join(repo, 'does-not-exist'))).rejects.toBeInstanceOf(BadRequestException);
  });
});
