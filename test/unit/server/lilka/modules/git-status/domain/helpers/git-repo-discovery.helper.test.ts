import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, realpath, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { discoverGitRepositories, invalidateGitRepositoryDiscoveryCache } from '@/server/lilka/projects/git-status/domain/helpers/git-repo-discovery.helper';
import { inspectGitWorkspace } from '@/server/shared/helpers/git-workspace.helper';

const execFileAsync = promisify(execFile);

async function initializeRepository(repositoryPath: string): Promise<void> {
  await mkdir(repositoryPath, { recursive: true });
  await execFileAsync('git', ['init'], { cwd: repositoryPath });
}

describe('discoverGitRepositories caching', () => {
  let workspaceRoot: string;

  beforeEach(async () => {
    workspaceRoot = await mkdtemp(join(tmpdir(), 'lilka-git-discovery-'));
    await invalidateGitRepositoryDiscoveryCache();
  });

  afterEach(async () => {
    await invalidateGitRepositoryDiscoveryCache();
    await rm(workspaceRoot, { recursive: true, force: true });
  });

  test('discovers a repo at the workspace root', async () => {
    await initializeRepository(workspaceRoot);

    const repos = await discoverGitRepositories(workspaceRoot);
    expect(repos).toHaveLength(1);
  });

  test('discovers child repositories inside an initialized wrapper without commits', async () => {
    await initializeRepository(workspaceRoot);
    const child = join(workspaceRoot, 'api');
    await initializeRepository(child);
    const inspection = await inspectGitWorkspace(workspaceRoot, { fresh: true });
    expect(inspection.kind).toBe('repository_container');
    expect(inspection.repositories).toEqual([await realpath(child)]);
  });

  test('keeps a committed root as the boundary for nested repositories', async () => {
    await initializeRepository(workspaceRoot);
    await execFileAsync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@lilka.local', 'commit', '--allow-empty', '-m', 'initial'], {
      cwd: workspaceRoot,
    });
    await initializeRepository(join(workspaceRoot, 'api'));
    const inspection = await inspectGitWorkspace(workspaceRoot, { fresh: true });
    expect(inspection.kind).toBe('single_repository');
    expect(inspection.repositories).toEqual([await realpath(workspaceRoot)]);
  });

  test('does not treat an arbitrary .git entry as a valid repository', async () => {
    await mkdir(join(workspaceRoot, 'broken', '.git'), { recursive: true });

    expect(await discoverGitRepositories(workspaceRoot)).toEqual([]);
  });

  test('serves a cached result on the second call instead of re-walking the tree', async () => {
    await initializeRepository(workspaceRoot);

    const first = await discoverGitRepositories(workspaceRoot);

    // A repo created after the first discovery must NOT show up while the cache is warm —
    // this is exactly what proves the second call did not re-walk the filesystem tree.
    await initializeRepository(join(workspaceRoot, 'nested-pkg'));

    const second = await discoverGitRepositories(workspaceRoot);
    expect(second).toEqual(first);
    expect(second).toHaveLength(1);
  });

  test('re-walks the tree again after the cache is explicitly invalidated', async () => {
    await initializeRepository(join(workspaceRoot, 'first-pkg'));
    await discoverGitRepositories(workspaceRoot);

    await initializeRepository(join(workspaceRoot, 'second-pkg'));

    await invalidateGitRepositoryDiscoveryCache(workspaceRoot);

    const afterInvalidate = await discoverGitRepositories(workspaceRoot);
    expect(afterInvalidate).toHaveLength(2);
  });

  test('stops descending after a repository root so nested repos and submodules remain owned by it', async () => {
    await initializeRepository(join(workspaceRoot, 'parent'));
    await initializeRepository(join(workspaceRoot, 'parent', 'nested'));

    const repositories = await discoverGitRepositories(workspaceRoot);

    expect(repositories).toHaveLength(1);
    expect(repositories[0]).toEndWith('/parent');
  });

  test('ignores repositories below direct children, including in a mixed workspace', async () => {
    const direct = join(workspaceRoot, 'api');
    const deep = join(workspaceRoot, 'apps', 'web');
    await initializeRepository(direct);
    await initializeRepository(deep);

    expect(await discoverGitRepositories(workspaceRoot)).toEqual([await realpath(direct)]);
  });

  test('returns direct repositories in deterministic path order', async () => {
    const zebra = join(workspaceRoot, 'zebra');
    const alpha = join(workspaceRoot, 'alpha');
    await initializeRepository(zebra);
    await initializeRepository(alpha);

    expect(await discoverGitRepositories(workspaceRoot)).toEqual([await realpath(alpha), await realpath(zebra)]);
  });

  test('does not follow a direct-child symlink to a repository', async () => {
    const externalRoot = await mkdtemp(join(tmpdir(), 'lilka-git-discovery-external-'));
    try {
      await initializeRepository(externalRoot);
      await symlink(externalRoot, join(workspaceRoot, 'linked-repository'));

      expect(await discoverGitRepositories(workspaceRoot)).toEqual([]);
    } finally {
      await rm(externalRoot, { recursive: true, force: true });
    }
  });

  test('treats .agents as an explicit direct-child control repository', async () => {
    const controlRepository = join(workspaceRoot, '.agents');
    await initializeRepository(controlRepository);

    expect(await discoverGitRepositories(workspaceRoot)).toEqual([await realpath(controlRepository)]);
    const inspection = await inspectGitWorkspace(workspaceRoot, { fresh: true });
    expect(inspection.repositories).toEqual([]);
    expect(inspection.workspaceControlRepository).toBe(await realpath(controlRepository));
  });

  test('does not classify a repository as a plain folder when Git cannot be started', async () => {
    await initializeRepository(workspaceRoot);
    const originalPath = process.env.PATH;
    try {
      process.env.PATH = workspaceRoot;
      await expect(inspectGitWorkspace(workspaceRoot, { fresh: true })).rejects.toThrow();
      await expect(discoverGitRepositories(workspaceRoot, { fresh: true })).rejects.toThrow();
    } finally {
      process.env.PATH = originalPath;
    }
    expect((await inspectGitWorkspace(workspaceRoot)).repositories).toEqual([await realpath(workspaceRoot)]);
    expect(await discoverGitRepositories(workspaceRoot)).toEqual([await realpath(workspaceRoot)]);
  });

  test('keeps separate cache entries per workspace root', async () => {
    const otherRoot = await mkdtemp(join(tmpdir(), 'lilka-git-discovery-other-'));
    try {
      await initializeRepository(workspaceRoot);
      // otherRoot has no .git — should discover zero repos, independent of workspaceRoot's cache.

      const reposA = await discoverGitRepositories(workspaceRoot);
      const reposB = await discoverGitRepositories(otherRoot);

      expect(reposA).toHaveLength(1);
      expect(reposB).toHaveLength(0);
    } finally {
      await rm(otherRoot, { recursive: true, force: true });
    }
  });
});
