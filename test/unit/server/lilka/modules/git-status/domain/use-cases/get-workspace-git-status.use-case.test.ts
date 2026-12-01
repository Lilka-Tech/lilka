import { afterEach, describe, expect, it } from 'bun:test';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { invalidateGitRepositoryDiscoveryCache } from '@/server/lilka/projects/git-status/domain/helpers/git-repo-discovery.helper';
import { GetWorkspaceGitStatusUseCase } from '@/server/lilka/projects/git-status/domain/use-cases/get-workspace-git-status.use-case';
import { GitServiceAdapter } from '@/server/lilka/projects/git-status/outbound/adapters/git-service.adapter';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const execFileAsync = promisify(execFile);
const temporaryDirectories: string[] = [];

async function git(cwd: string, args: string[]): Promise<void> {
  await execFileAsync('git', args, { cwd });
}

describe('GetWorkspaceGitStatusUseCase multi-repository refresh', () => {
  afterEach(async () => {
    await invalidateGitRepositoryDiscoveryCache();
    await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
  });

  it('aggregates repository-qualified paths and reflects later deletes and commits', async () => {
    const workspace = await mkdtemp(join(tmpdir(), 'lilka-workspace-status-'));
    temporaryDirectories.push(workspace);
    const api = join(workspace, 'api');
    const web = join(workspace, 'web');
    await mkdir(api);
    await mkdir(web);
    for (const repository of [api, web]) {
      await git(repository, ['init']);
      await writeFile(join(repository, 'tracked.txt'), 'initial\n');
      await git(repository, ['add', 'tracked.txt']);
      await git(repository, ['-c', 'user.name=Test', '-c', 'user.email=test@local', 'commit', '-m', 'initial']);
    }

    await writeFile(join(api, 'new.ts'), 'export {};\n');
    await unlink(join(web, 'tracked.txt'));

    const logger = createPinoLoggerMock() as any;
    const useCase = new GetWorkspaceGitStatusUseCase(logger, new GitServiceAdapter(logger));
    const changed = await useCase.execute({ cwd: workspace, includeIgnoredPaths: false });

    expect(changed.entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: 'api/new.ts', workStatus: '?' }),
        expect.objectContaining({ path: 'web/tracked.txt', unstaged: true }),
      ]),
    );

    await git(api, ['add', '-A']);
    await git(api, ['-c', 'user.name=Test', '-c', 'user.email=test@local', 'commit', '-m', 'api change']);
    const refreshed = await useCase.execute({ cwd: workspace, includeIgnoredPaths: false });

    expect(refreshed.entries.some((entry) => entry.path === 'api/new.ts')).toBe(false);
    expect(refreshed.entries.some((entry) => entry.path === 'web/tracked.txt')).toBe(true);
  });
});
