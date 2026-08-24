import { describe, expect, it } from 'bun:test';
import { ChangeScopeStatus } from '@/server/lilka/change-scopes/domain/enums/change-scope.enum';
import { ChangeScopeReconciliationSeed } from '@/server/lilka/change-scopes/outbound/seed/change-scope-reconciliation.seed';
import { WorkspaceLineageStatus } from '@/server/lilka/workspace-lineages/domain/enums/workspace-lineage.enum';

describe('ChangeScopeReconciliationSeed', () => {
  it('repairs integrated scopes that were downgraded while lineage still has promotedRevisionId', async () => {
    const scope: any = {
      id: 'scope-1',
      legacyLineageId: 'lineage-1',
      status: ChangeScopeStatus.QUIESCENT,
      pendingFeedback: false,
      integratedAt: new Date('2026-08-24T12:00:00.000Z'),
      integratedSnapshotId: 'snapshot-1',
      latestSnapshotId: 'snapshot-1',
      workspacePath: '/tmp/workspace',
      statusReason: null,
    };
    const updates: any[] = [];
    const seed = new ChangeScopeReconciliationSeed(
      {
        findWithLegacyLineage: async () => [scope],
        update: async (id: string, patch: any) => {
          updates.push({ id, patch });
          Object.assign(scope, patch);
          return scope;
        },
      } as any,
      {
        find: async () => [
          {
            id: 'lineage-1',
            status: WorkspaceLineageStatus.ACTIVE,
            promotedRevisionId: 'revision-1',
            promotedAt: new Date('2026-08-24T12:00:00.000Z'),
            pendingFeedback: false,
            promotionError: null,
            promotionEligibleAt: null,
            updatedAt: new Date('2026-08-24T12:00:00.000Z'),
          },
        ],
      } as any,
      { warn: () => undefined } as any,
    );

    await seed.reconcile();

    expect(scope.status).toBe(ChangeScopeStatus.INTEGRATED);
    expect(scope.workspacePath).toBeNull();
    expect(updates.some((entry) => entry.patch.status === ChangeScopeStatus.INTEGRATED)).toBe(true);
  });
});
