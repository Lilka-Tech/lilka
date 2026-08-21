import { afterEach, describe, expect, it } from 'bun:test';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, realpath } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { BadRequestException } from '@nestjs/common';
import { ProjectWorkspacePolicyService } from '@/server/lilka/projects/domain/services/project-workspace-policy.service';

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

  it('rejects missing and non-Git folders', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'lilka-project-plain-'));
    temporaryDirectories.push(directory);

    await expect(service.validateAndNormalize(null)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.validateAndNormalize(directory)).rejects.toBeInstanceOf(BadRequestException);
  });
});
