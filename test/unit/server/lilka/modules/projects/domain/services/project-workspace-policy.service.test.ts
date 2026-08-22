import { afterEach, describe, expect, it } from 'bun:test';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, realpath } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { BadRequestException } from '@nestjs/common';
import { ProjectWorkspacePolicyService } from '@/server/lilka/projects/domain/services/project-workspace-policy.service';
import { GitWorkspaceKind } from '@/server/shared/helpers/git-workspace.helper';

const execFileAsync = promisify(execFile);
const temporaryDirectories: string[] = [];

describe('ProjectWorkspacePolicyService', () => {
  const service = new ProjectWorkspacePolicyService();

  afterEach(async () => {
    for (const directory of temporaryDirectories.splice(0)) {
      await execFileAsync('rm', ['-rf', directory]);
    }
  });

  it('keeps the home project as the only non-Git exception', async () => {
    expect(await service.validateAndNormalize(homedir())).toBe(homedir());
  });

  it('accepts the canonical root of a Git repository', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'lilka-project-git-'));
    temporaryDirectories.push(repository);
    await execFileAsync('git', ['init'], { cwd: repository });

    expect(await service.validateAndNormalize(repository)).toBe(await realpath(repository));
  });

  it('rejects a repository subdirectory and reports the required root', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'lilka-project-git-'));
    temporaryDirectories.push(repository);
    const nested = join(repository, 'nested');
    await mkdir(nested);
    await execFileAsync('git', ['init'], { cwd: repository });

    await expect(service.validateAndNormalize(nested)).rejects.toThrow(repository);
  });

  it('accepts a plain folder containing independent Git repositories', async () => {
    const workspace = await mkdtemp(join(tmpdir(), 'lilka-project-workspace-'));
    temporaryDirectories.push(workspace);
    const apiRepository = join(workspace, 'api');
    const webRepository = join(workspace, 'apps', 'web');
    await mkdir(apiRepository, { recursive: true });
    await mkdir(webRepository, { recursive: true });
    await execFileAsync('git', ['init'], { cwd: apiRepository });
    await execFileAsync('git', ['init'], { cwd: webRepository });

    const inspection = await service.validate(workspace);

    expect(inspection.root).toBe(await realpath(workspace));
    expect(inspection.kind).toBe(GitWorkspaceKind.RepositoryContainer);
    expect(inspection.repositories.toSorted()).toEqual([await realpath(apiRepository), await realpath(webRepository)].toSorted());
    expect(await service.validateAndNormalize(workspace)).toBe(await realpath(workspace));
  });

  it('rejects missing and non-Git folders', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'lilka-project-plain-'));
    temporaryDirectories.push(directory);

    await expect(service.validateAndNormalize(null)).rejects.toBeInstanceOf(BadRequestException);
    // Plain (non-git) folders are now accepted as Unconfigured workspaces
    const result = await service.validateAndNormalize(directory);
    expect(result).toBe(await realpath(directory));
  });
});
