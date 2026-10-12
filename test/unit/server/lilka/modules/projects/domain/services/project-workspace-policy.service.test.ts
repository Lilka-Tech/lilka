import { afterEach, describe, expect, it } from 'bun:test';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, realpath, symlink } from 'node:fs/promises';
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

  it('reserves the home bypass for the persisted Default project', async () => {
    await expect(service.validateAndNormalize(homedir())).rejects.toThrow('reservada ao projeto Default');
    expect(await service.validateAndNormalize(homedir(), { allowHome: true })).toBe(await realpath(homedir()));
  });

  it('accepts the canonical root of a Git repository', async () => {
    const repository = await mkdtemp(join(tmpdir(), 'lilka-project-git-'));
    temporaryDirectories.push(repository);
    await execFileAsync('git', ['init'], { cwd: repository });

    expect(await service.validateAndNormalize(repository)).toBe(await realpath(repository));
  });

  it('canonicalizes a selected root symlink to its repository target', async () => {
    const parent = await mkdtemp(join(tmpdir(), 'lilka-project-link-'));
    const repository = await mkdtemp(join(tmpdir(), 'lilka-project-target-'));
    temporaryDirectories.push(parent, repository);
    await execFileAsync('git', ['init'], { cwd: repository });
    const linkedRoot = join(parent, 'linked-root');
    await symlink(repository, linkedRoot);

    const inspection = await service.validate(linkedRoot);

    expect(inspection.root).toBe(await realpath(repository));
    expect(inspection.repositories).toEqual([await realpath(repository)]);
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
    const ignoredRepository = join(workspace, 'apps', 'web');
    await mkdir(apiRepository, { recursive: true });
    await mkdir(ignoredRepository, { recursive: true });
    await execFileAsync('git', ['init'], { cwd: apiRepository });
    await execFileAsync('git', ['init'], { cwd: ignoredRepository });

    const inspection = await service.validate(workspace);

    expect(inspection.root).toBe(await realpath(workspace));
    expect(inspection.kind).toBe(GitWorkspaceKind.RepositoryContainer);
    expect(inspection.repositories).toEqual([await realpath(apiRepository)]);
    expect(await service.validateAndNormalize(workspace)).toBe(await realpath(workspace));
  });

  it('accepts a plain folder without Git', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'lilka-project-plain-'));
    temporaryDirectories.push(directory);

    await expect(service.validateAndNormalize(null)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.validateAndNormalize(join(directory, 'missing'))).rejects.toThrow('não existe ou não pode ser acessada');

    const inspection = await service.validate(directory);
    expect(inspection.kind).toBe(GitWorkspaceKind.PlainFolder);
    expect(inspection.repositories).toEqual([]);
    expect(await service.validateAndNormalize(directory)).toBe(await realpath(directory));
  });

  it('accepts a workspace folder even when Git exists only in nested children', async () => {
    const workspace = await mkdtemp(join(tmpdir(), 'lilka-project-deep-'));
    temporaryDirectories.push(workspace);
    const repository = join(workspace, 'apps', 'web');
    await mkdir(repository, { recursive: true });
    await execFileAsync('git', ['init'], { cwd: repository });

    const inspection = await service.validate(workspace);
    expect(inspection.kind).toBe(GitWorkspaceKind.PlainFolder);
    expect(inspection.repositories).toEqual([]);
  });
});
