import { describe, expect, it } from 'bun:test';
import { WorkspaceRootStatus, WorkspaceSyncStatus } from '@/server/lilka/workspace-lineages/domain/enums/workspace-lineage.enum';
import { WorkspaceRootService } from '@/server/lilka/workspace-lineages/domain/services/workspace-root.service';

function fixture(remote: { upstream: string | null; ahead: number; behind: number; headSha: string }) {
  const root: any = {
    id: 'root',
    projectId: 'project',
    repositoryId: 'repo',
    repositoryPath: '/repo',
    worktreePath: '/repo',
    branch: 'main',
    status: WorkspaceRootStatus.ACTIVE,
  };
  const updates: any[] = [];
  const pushes: any[] = [];
  const service = new WorkspaceRootService(
    {
      findById: async () => root,
      update: async (_id: string, data: any) => {
        updates.push(data);
        Object.assign(root, data);
        return root;
      },
    } as any,
    { findByRootId: async () => [] } as any,
    { inspectRemoteBranch: async () => remote, pushBranch: async (...args: any[]) => pushes.push(args) } as any,
    { findActiveByRootId: async () => [{ syncStatus: WorkspaceSyncStatus.SYNCED }] } as any,
    { findOpenForRoot: async () => null } as any,
  );
  return { service, root, updates, pushes };
}

describe('WorkspaceRootService.publish', () => {
  it('publishes a synchronized root and records the exact SHA', async () => {
    const { service, root, pushes } = fixture({ upstream: 'origin/main', ahead: 2, behind: 0, headSha: 'abc123' });
    await service.publish(root.id);
    expect(pushes).toEqual([['/repo', 'main', true]]);
    expect(root).toMatchObject({ ahead: 0, behind: 0, publishedSha: 'abc123', publishError: null });
  });

  it('refuses remote divergence and never force pushes', async () => {
    const { service, root, pushes } = fixture({ upstream: 'origin/main', ahead: 1, behind: 2, headSha: 'abc123' });
    await expect(service.publish(root.id)).rejects.toThrow('behind origin/main by 2');
    expect(pushes).toHaveLength(0);
    expect(root.publishError).toContain('behind origin/main');
  });
});
