import { describe, expect, it } from 'bun:test';
import { ChangeScopeFreshness, ChangeScopeStatus } from '@/server/lilka/change-scopes/domain/enums/change-scope.enum';
import { ChangeSnapshotService } from '@/server/lilka/change-scopes/domain/services/change-snapshot.service';

describe('ChangeSnapshotService multi-repository capture', () => {
  it('captures each repository independently and returns repo-qualified aggregate changes', async () => {
    const scope = { id: 'scope-1', projectId: 'project-1', changeVersion: 3 };
    const repositories = [repository('child-api', 'repo-api', 'api', '/bundle/api'), repository('child-web', 'repo-web', 'web', '/bundle/web')];
    const stored: any[] = [];
    const service = new ChangeSnapshotService(
      {
        findById: async () => scope,
        update: async (_id: string, patch: any) => Object.assign(scope, patch),
      } as any,
      {
        findByScopeId: async () => repositories,
        update: async (id: string, patch: any) =>
          Object.assign(
            repositories.find((item) => item.id === id),
            patch,
          ),
      } as any,
      {
        findByScopeAndVersion: async (scopeId: string, version: number) =>
          stored.find((item) => item.scopeId === scopeId && item.repositoryScopeId == null && item.version === version) ?? null,
        findByRepositoryAndVersion: async (repositoryScopeId: string, version: number) =>
          stored.find((item) => item.repositoryScopeId === repositoryScopeId && item.version === version) ?? null,
        create: async (input: any) => {
          const snapshot = { id: `snapshot-${stored.length + 1}`, ...input };
          stored.push(snapshot);
          return snapshot;
        },
      } as any,
      {
        diffIncludingUntracked: async (workspacePath: string) => `diff:${workspacePath}`,
      } as any,
      {
        parse: (diff: string) => [{ path: diff.includes('/api') ? 'src/api.ts' : 'src/web.tsx', status: 'modified', hunks: [] }],
      } as any,
      {} as any,
    );

    const snapshot = await service.capture(scope.id);

    expect(snapshot.changes).toEqual([
      expect.objectContaining({ repositoryId: 'repo-api', repositoryRelativePath: 'api', workspaceRelativePath: 'api/src/api.ts' }),
      expect.objectContaining({ repositoryId: 'repo-web', repositoryRelativePath: 'web', workspaceRelativePath: 'web/src/web.tsx' }),
    ]);
    expect(repositories.every((item) => item.freshness === ChangeScopeFreshness.LIVE)).toBe(true);
    expect(stored).toHaveLength(3);
  });

  it('captures a new repository snapshot after its change version advances', async () => {
    const scope = { id: 'scope-1', projectId: 'project-1', changeVersion: 1 };
    const repositories = [repository('child-api', 'repo-api', 'api', '/bundle/api')];
    const stored: any[] = [];
    let diffSequence = 0;
    const service = createService(scope, repositories, stored, async () => `diff-${++diffSequence}`);

    const first = await service.capture(scope.id);
    repositories[0]!.changeVersion += 1;
    repositories[0]!.freshness = ChangeScopeFreshness.RECONCILING;
    scope.changeVersion += 1;
    const second = await service.capture(scope.id);

    expect(first.id).not.toBe(second.id);
    expect(diffSequence).toBe(2);
    expect(stored.filter((item) => item.repositoryScopeId === 'child-api')).toHaveLength(2);
  });

  it('retries a failed repository capture instead of caching an empty failure snapshot', async () => {
    const scope = { id: 'scope-1', projectId: 'project-1', changeVersion: 1 };
    const repositories = [repository('child-api', 'repo-api', 'api', '/bundle/api')];
    const stored: any[] = [];
    let attempts = 0;
    const service = createService(scope, repositories, stored, async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('repository unavailable');
      return 'diff-recovered';
    });

    await expect(service.capture(scope.id)).rejects.toThrow('repository unavailable');
    expect(stored).toHaveLength(0);
    const recovered = await service.capture(scope.id);

    expect(attempts).toBe(2);
    expect(recovered.changes).toHaveLength(1);
    expect(repositories[0]!.freshness).toBe(ChangeScopeFreshness.LIVE);
  });
});

function createService(scope: any, repositories: any[], stored: any[], diffIncludingUntracked: (workspacePath: string) => Promise<string>) {
  return new ChangeSnapshotService(
    { findById: async () => scope, update: async (_id: string, patch: any) => Object.assign(scope, patch) } as any,
    {
      findByScopeId: async () => repositories,
      update: async (id: string, patch: any) =>
        Object.assign(
          repositories.find((item) => item.id === id),
          patch,
        ),
    } as any,
    {
      findByScopeAndVersion: async (scopeId: string, version: number) =>
        stored.find((item) => item.scopeId === scopeId && item.repositoryScopeId == null && item.version === version) ?? null,
      findByRepositoryAndVersion: async (repositoryScopeId: string, version: number) =>
        stored.find((item) => item.repositoryScopeId === repositoryScopeId && item.version === version) ?? null,
      create: async (input: any) => {
        const snapshot = { id: `snapshot-${stored.length + 1}`, ...input };
        stored.push(snapshot);
        return snapshot;
      },
    } as any,
    { diffIncludingUntracked } as any,
    { parse: () => [{ path: 'src/app.ts', status: 'modified', hunks: [] }] } as any,
    {} as any,
  );
}

function repository(id: string, repositoryId: string, repositoryRelativePath: string, workspacePath: string) {
  return {
    id,
    scopeId: 'scope-1',
    repositoryId,
    repositoryRelativePath,
    repositoryPath: `/project/${repositoryRelativePath}`,
    workspacePath,
    destinationBranch: 'main',
    baseSha: `base-${repositoryId}`,
    headSha: `head-${repositoryId}`,
    changeVersion: 1,
    status: ChangeScopeStatus.ACTIVE,
    freshness: ChangeScopeFreshness.RECONCILING,
  };
}
