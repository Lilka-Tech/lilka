import { describe, expect, it, mock } from 'bun:test';
import {
  TaskRevisionReviewStatus,
  WorkspaceBundlePromotionMemberStatus,
  WorkspaceBundlePromotionStatus,
} from '@/server/lilka/workspace-lineages/domain/enums/workspace-lineage.enum';
import { WorkspaceBundlePromotionService } from '@/server/lilka/workspace-lineages/domain/services/workspace-bundle-promotion.service';

describe('WorkspaceBundlePromotionService', () => {
  it('exposes a conflicted aggregate with repository-qualified member states', async () => {
    const service = new WorkspaceBundlePromotionService(
      {} as never,
      {
        findLatestByTaskId: mock(async () => ({ id: 'promotion-1', status: WorkspaceBundlePromotionStatus.FAILED, error: null, updatedAt: new Date(0) })),
        findMembers: mock(async () => [
          { lineageId: 'lineage-api', status: WorkspaceBundlePromotionMemberStatus.PROMOTED, error: null },
          { lineageId: 'lineage-web', status: WorkspaceBundlePromotionMemberStatus.CONFLICTED, error: 'branch moved' },
        ]),
      } as never,
      {} as never,
      {
        findById: mock(async (id: string) => ({
          repositoryId: id === 'lineage-api' ? 'repo-api' : 'repo-web',
          repositoryRelativePath: id === 'lineage-api' ? 'api' : 'web',
        })),
      } as never,
      {} as never,
      {} as never,
      {} as never,
    );

    expect(await service.queryByTask('task-1')).toEqual(
      expect.objectContaining({
        taskId: 'task-1',
        status: 'conflicted',
        members: [
          expect.objectContaining({ repositoryId: 'repo-api', repositoryRelativePath: 'api', status: 'complete' }),
          expect.objectContaining({ repositoryId: 'repo-web', repositoryRelativePath: 'web', status: 'conflicted', error: 'branch moved' }),
        ],
      }),
    );
  });

  it('blocks the aggregate while any task in the bundle is active', async () => {
    const update = mock(async () => null);
    const service = new WorkspaceBundlePromotionService(
      { count: mock(async () => 1) } as never,
      { findNonTerminal: mock(async () => [{ id: 'promotion-1', workspaceBundleId: 'bundle-1' }]), update } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    expect(await service.reconcile()).toEqual({ attempted: 1, complete: 0 });
    expect(update).toHaveBeenCalledWith('promotion-1', {
      status: WorkspaceBundlePromotionStatus.BLOCKED,
      error: '1 task(s) still active.',
    });
  });

  it('retries only non-promoted members and completes cleanup after all members are promoted', async () => {
    const promotedRevision = { id: 'revision-1', lineageId: 'lineage-1', headSha: 'head-1', reviewStatus: TaskRevisionReviewStatus.PROMOTED };
    const pendingRevision = { id: 'revision-2', lineageId: 'lineage-2', headSha: 'head-2', reviewStatus: TaskRevisionReviewStatus.UNREVIEWED };
    let members = [
      { id: 'member-1', lineageId: 'lineage-1', revisionId: 'revision-1', status: WorkspaceBundlePromotionMemberStatus.PROMOTED },
      { id: 'member-2', lineageId: 'lineage-2', revisionId: 'revision-2', status: WorkspaceBundlePromotionMemberStatus.FAILED },
    ];
    const updateMember = mock(async (id: string, patch: Record<string, unknown>) => {
      members = members.map((member) => (member.id === id ? ({ ...member, ...patch } as (typeof members)[number]) : member));
      return members.find((member) => member.id === id) ?? null;
    });
    const cleanupLineage = mock(async () => ({ cleaned: true }));
    const promoteRevision = mock(async () => ({ promoted: true, revision: pendingRevision }));
    const bundleUpdate = mock(async () => null);
    const service = new WorkspaceBundlePromotionService(
      { count: mock(async () => 0) } as never,
      {
        findNonTerminal: mock(async () => [{ id: 'promotion-1', workspaceBundleId: 'bundle-1' }]),
        findMembers: mock(async () => members),
        update: mock(async () => null),
        updateMember,
      } as never,
      { update: bundleUpdate } as never,
      { findById: mock(async (id: string) => ({ id, pendingFeedback: false, promotionEligibleAt: new Date(0) })) } as never,
      { findById: mock(async (id: string) => (id === 'revision-1' ? promotedRevision : pendingRevision)) } as never,
      { promoteRevision, cleanupLineage } as never,
      { cleanupBundle: mock(async () => true) } as never,
    );

    expect(await service.reconcile()).toEqual({ attempted: 1, complete: 1 });
    expect(promoteRevision).toHaveBeenCalledTimes(1);
    expect(promoteRevision).toHaveBeenCalledWith('revision-2');
    expect(cleanupLineage).toHaveBeenCalledTimes(2);
    expect(bundleUpdate).toHaveBeenCalledWith('bundle-1', expect.objectContaining({ activeCompositeRootPath: null }));
  });

  it('never promotes workspace files for a legacy (schemaVersion 0) bundle, even with an active composite root', async () => {
    const promotedRevision = { id: 'revision-1', lineageId: 'lineage-1', headSha: 'head-1', reviewStatus: TaskRevisionReviewStatus.PROMOTED };
    let members = [{ id: 'member-1', lineageId: 'lineage-1', revisionId: 'revision-1', status: WorkspaceBundlePromotionMemberStatus.PENDING }];
    const updateMember = mock(async (id: string, patch: Record<string, unknown>) => {
      members = members.map((member) => (member.id === id ? ({ ...member, ...patch } as (typeof members)[number]) : member));
      return members.find((member) => member.id === id) ?? null;
    });
    const promoteWorkspaceFiles = mock(async () => ({ changedFiles: [], headSha: 'head-1' }));
    const service = new WorkspaceBundlePromotionService(
      { count: mock(async () => 0) } as never,
      {
        findNonTerminal: mock(async () => [{ id: 'promotion-1', workspaceBundleId: 'bundle-1' }]),
        findMembers: mock(async () => members),
        update: mock(async () => null),
        updateMember,
      } as never,
      {
        findById: mock(async () => ({ id: 'bundle-1', schemaVersion: 0, activeCompositeRootPath: '/legacy/root', sourceRootPath: '/project' })),
        update: mock(async () => null),
      } as never,
      { findById: mock(async () => ({ id: 'lineage-1', pendingFeedback: false, promotionEligibleAt: new Date(0) })) } as never,
      { findById: mock(async () => promotedRevision) } as never,
      { promoteRevision: mock(async () => ({ promoted: true, revision: promotedRevision })), cleanupLineage: mock(async () => ({ cleaned: true })) } as never,
      { cleanupBundle: mock(async () => true) } as never,
      { promote: promoteWorkspaceFiles } as never,
    );

    expect(await service.reconcile()).toEqual({ attempted: 1, complete: 1 });
    expect(promoteWorkspaceFiles).not.toHaveBeenCalled();
  });
});
