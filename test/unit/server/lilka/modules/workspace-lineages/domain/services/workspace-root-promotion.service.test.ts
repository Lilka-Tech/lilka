import { describe, expect, it } from 'bun:test';
import { WorkspaceRootPromotionStatus, WorkspaceRootStatus } from '@/server/lilka/workspace-lineages/domain/enums/workspace-lineage.enum';
import { WorkspaceRootPromotionService } from '@/server/lilka/workspace-lineages/domain/services/workspace-root-promotion.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

function fixture(options?: { conflict?: boolean; cleanupFails?: boolean }) {
  const roots: Record<string, any> = {
    source: { id: 'source', branch: 'main', repositoryPath: '/repo', worktreePath: '/repo', headSha: 'source-sha', status: WorkspaceRootStatus.ACTIVE },
    feature: {
      id: 'feature',
      branch: 'feature/payments',
      repositoryPath: '/repo',
      worktreePath: '/feature',
      headSha: 'feature-sha',
      sourceRootId: 'source',
      status: WorkspaceRootStatus.ACTIVE,
    },
  };
  const records = new Map<string, any>();
  const promotionRepository = {
    findOpenForFeature: async () => null,
    findByRoot: async () => [...records.values()],
    findById: async (id: string) => records.get(id) ?? null,
    findRecoverable: async () => [],
    create: async (input: any) => {
      const item = { id: 'promotion', attempt: 0, createdAt: new Date(), updatedAt: new Date(), ...input };
      records.set(item.id, item);
      return item;
    },
    update: async (id: string, input: any) => {
      const item = Object.assign(records.get(id), input, { updatedAt: new Date() });
      return item;
    },
  };
  const rootRepository = { update: async (id: string, input: any) => Object.assign(roots[id], input) };
  const rootService = {
    require: async (id: string) => roots[id],
    serializeMany: async (_ids: string[], operation: () => Promise<any>) => operation(),
  };
  const git = {
    resolveCommit: async (_path: string, ref: string) => (ref === 'main' ? 'source-sha' : 'feature-sha'),
    isAncestor: async () => false,
    hasUncommittedChanges: async () => false,
    createTechnicalPromotionWorktree: async () => '/technical',
    resetTechnicalPromotionWorktree: async () => undefined,
    mergeRootInTechnicalWorktree: async () => (options?.conflict ? { conflicted: true, files: ['shared.ts'] } : { conflicted: false, files: [] }),
    commitTechnicalPromotion: async () => 'merge-sha',
    updateRootRefAtomically: async () => undefined,
    removeTechnicalPromotionWorktree: async () => {
      if (options?.cleanupFails) throw new Error('busy');
      return true;
    },
  };
  const synchronizeCalls: Array<[string, string]> = [];
  const service = new WorkspaceRootPromotionService(
    promotionRepository as any,
    rootRepository as any,
    rootService as any,
    { findByRootId: async () => [] } as any,
    { findActiveByRootId: async () => [] } as any,
    git as any,
    { synchronizeRoot: async (id: string, sha: string) => synchronizeCalls.push([id, sha]) } as any,
    createPinoLoggerMock() as any,
  );
  return { service, roots, records, synchronizeCalls };
}

describe('WorkspaceRootPromotionService', () => {
  it('promotes through a technical worktree and records the source advance', async () => {
    const { service, roots, synchronizeCalls } = fixture();
    const promotion = await service.promote('feature');

    expect(promotion.status).toBe(WorkspaceRootPromotionStatus.COMPLETED);
    expect(promotion.mergeCommitSha).toBe('merge-sha');
    expect(promotion.technicalWorktreePath).toBeNull();
    expect(roots.source.headSha).toBe('merge-sha');
    expect(roots.feature.lastPromotedHeadSha).toBe('feature-sha');
    expect(synchronizeCalls).toEqual([['source', 'merge-sha']]);
  });

  it('keeps a conflict scoped to the promotion and preserves its technical workspace', async () => {
    const { service, roots } = fixture({ conflict: true });
    const promotion = await service.promote('feature');

    expect(promotion.status).toBe(WorkspaceRootPromotionStatus.CONFLICTED);
    expect(promotion.conflictData.files).toEqual(['shared.ts']);
    expect(promotion.technicalWorktreePath).toBe('/technical');
    expect(roots.source).toMatchObject({ headSha: 'source-sha', status: WorkspaceRootStatus.ACTIVE });
  });

  it('does not roll back a successful promotion when physical cleanup fails', async () => {
    const { service } = fixture({ cleanupFails: true });
    const promotion = await service.promote('feature');

    expect(promotion.status).toBe(WorkspaceRootPromotionStatus.CLEANUP_PENDING);
    expect(promotion.completedAt).toBeInstanceOf(Date);
    expect(promotion.error).toContain('cleanup is pending');
  });
});
