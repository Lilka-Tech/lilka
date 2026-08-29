import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { TigGitContextService } from '@/server/lilka/tig/domain/services/tig-git-context.service';

const directories: string[] = [];
const git = (cwd: string, ...args: string[]) => {
  const result = Bun.spawnSync(['git', ...args], { cwd, stdout: 'pipe', stderr: 'pipe' });
  if (result.exitCode !== 0) throw new Error(result.stderr.toString());
};

afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe('TIG Git context for repository containers', () => {
  it('returns one independently addressable repo/branch entry per Git repository', async () => {
    const rootPath = mkdtempSync(join(tmpdir(), 'lilka-multi-repo-'));
    directories.push(rootPath);
    const paths = [join(rootPath, 'api'), join(rootPath, 'web')];
    for (const path of paths) {
      git(rootPath, 'init', '-b', 'main', path);
      git(path, 'config', 'user.name', 'Test');
      git(path, 'config', 'user.email', 'test@example.com');
      writeFileSync(join(path, 'README.md'), `${basename(path)}\n`);
      git(path, 'add', '.');
      git(path, 'commit', '-m', 'initial');
    }
    const root = { id: 'root-1', projectId: 'project-1' };
    const members = paths.map((path) => ({
      id: `member-${basename(path)}`,
      rootId: root.id,
      repositoryId: `repo-${basename(path)}`,
      repositoryPath: path,
      repositoryRelativePath: basename(path),
      materializedPath: path,
      driver: 'git',
      baseBranch: 'main',
    }));
    const service = new TigGitContextService(
      { findOneBy: async () => root } as never,
      { find: async () => [] } as never,
      { find: async () => [] } as never,
      { findOneBy: async () => null } as never,
      { count: async () => 0 } as never,
      { ensureProjectMembers: async () => ({ root, members }) } as never,
    );

    const context = await service.query({ rootId: root.id });

    expect(context.repositories.map(({ repositoryId, name, baseBranch }) => ({ repositoryId, name, baseBranch }))).toEqual([
      { repositoryId: 'repo-api', name: 'api', baseBranch: 'main' },
      { repositoryId: 'repo-web', name: 'web', baseBranch: 'main' },
    ]);
    expect(context.repositories.every((repository) => repository.mutable === false)).toBe(true);
  });
});
