import { describe, expect, it, mock } from 'bun:test';
import { ChangeScopeIntegrationWorkspaceService } from '@/server/lilka/change-scopes/domain/services/change-scope-integration-workspace.service';

describe('ChangeScopeIntegrationWorkspaceService', () => {
  it('reports snapshot paths missing from the destination branch', async () => {
    const service = new ChangeScopeIntegrationWorkspaceService(
      {} as any,
      { findByScopeId: async () => [] } as any,
      {
        findById: async () => ({
          changedFiles: ['hello_world.py', 'test.c'],
          changes: [
            { path: 'hello_world.py', status: 'modified' },
            { path: 'test.c', status: 'added' },
          ],
        }),
      } as any,
      {
        pathExistsAtRef: mock(async (_repositoryPath: string, _ref: string, path: string) => path === 'hello_world.py'),
        pathExistsOnDisk: mock(async () => true),
      } as any,
      {} as any,
    );

    await expect(
      service.findMissingIntegratedPaths({
        repositoryPath: '/project',
        destinationBranch: 'main',
        latestSnapshotId: 'snapshot-1',
      } as any),
    ).resolves.toEqual(['test.c']);
  });

  it('reports paths present in git but missing on disk', async () => {
    const service = new ChangeScopeIntegrationWorkspaceService(
      {} as any,
      { findByScopeId: async () => [] } as any,
      {
        findById: async () => ({
          changedFiles: ['test.html'],
          changes: [{ path: 'test.html', status: 'added' }],
        }),
      } as any,
      {
        pathExistsAtRef: mock(async () => true),
        pathExistsOnDisk: mock(async () => false),
        materializePathsAtRef: mock(async () => {}),
      } as any,
      {} as any,
    );

    await expect(
      service.findMissingIntegratedPaths({
        repositoryPath: '/project',
        destinationBranch: 'main',
        latestSnapshotId: 'snapshot-1',
      } as any),
    ).resolves.toEqual(['test.html']);
  });

  it('materializes non-deleted snapshot paths from the destination branch', async () => {
    const materializePathsAtRef = mock(async () => {});
    const service = new ChangeScopeIntegrationWorkspaceService(
      {} as any,
      { findByScopeId: async () => [] } as any,
      {
        findById: async () => ({
          changedFiles: ['test.html', 'removed.c'],
          changes: [
            { path: 'test.html', status: 'added' },
            { path: 'removed.c', status: 'deleted' },
          ],
        }),
      } as any,
      { materializePathsAtRef } as any,
      {} as any,
    );

    await service.materializeSnapshotPaths({
      repositoryPath: '/project',
      destinationBranch: 'main',
      latestSnapshotId: 'snapshot-1',
    } as any);

    expect(materializePathsAtRef).toHaveBeenCalledWith('/project', 'main', ['test.html']);
  });
});
