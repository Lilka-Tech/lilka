import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { discoverGitRepositories, invalidateGitRepositoryDiscoveryCache } from '@/server/lilka/git-status/outbound/helpers/git-repo-discovery.helper';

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
    await mkdir(join(workspaceRoot, '.git'));

    const repos = await discoverGitRepositories(workspaceRoot);
    expect(repos).toHaveLength(1);
  });

  test('serves a cached result on the second call instead of re-walking the tree', async () => {
    await mkdir(join(workspaceRoot, '.git'));

    const first = await discoverGitRepositories(workspaceRoot);

    // A repo created after the first discovery must NOT show up while the cache is warm —
    // this is exactly what proves the second call did not re-walk the filesystem tree.
    await mkdir(join(workspaceRoot, 'nested-pkg'));
    await mkdir(join(workspaceRoot, 'nested-pkg', '.git'));

    const second = await discoverGitRepositories(workspaceRoot);
    expect(second).toEqual(first);
    expect(second).toHaveLength(1);
  });

  test('re-walks the tree again after the cache is explicitly invalidated', async () => {
    await mkdir(join(workspaceRoot, '.git'));
    await discoverGitRepositories(workspaceRoot);

    await mkdir(join(workspaceRoot, 'nested-pkg'));
    await mkdir(join(workspaceRoot, 'nested-pkg', '.git'));

    await invalidateGitRepositoryDiscoveryCache(workspaceRoot);

    const afterInvalidate = await discoverGitRepositories(workspaceRoot);
    expect(afterInvalidate).toHaveLength(2);
  });

  test('keeps separate cache entries per workspace root', async () => {
    const otherRoot = await mkdtemp(join(tmpdir(), 'lilka-git-discovery-other-'));
    try {
      await mkdir(join(workspaceRoot, '.git'));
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
