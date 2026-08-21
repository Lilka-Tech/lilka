import { describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { WorkspacePromotionCoordinatorSeed } from '@/server/lilka/workspace-lineages/outbound/seed/workspace-promotion-coordinator.seed';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('WorkspacePromotionCoordinatorSeed', () => {
  it('adds promotion columns without scheduling legacy lineages for automatic promotion', async () => {
    const dataSource = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
    try {
      await dataSource.query(`CREATE TABLE workspace_lineage_entity (
        id varchar PRIMARY KEY NOT NULL,
        status text NOT NULL,
        updatedAt datetime NOT NULL
      )`);
      await dataSource.query("INSERT INTO workspace_lineage_entity(id, status, updatedAt) VALUES ('legacy', 'active', '2026-08-20 12:00:00')");
      const seed = new WorkspacePromotionCoordinatorSeed(
        dataSource,
        createPinoLoggerMock() as any,
        {
          reconcileInterruptedPromotions: async () => ({ attempted: 0, promoted: 0 }),
          reconcileEligiblePromotions: async () => ({ attempted: 0, promoted: 0 }),
        } as any,
      );

      await seed.onApplicationBootstrap();
      seed.onApplicationShutdown();

      const [legacy] = (await dataSource.query(
        "SELECT lastMeaningfulActivityAt, promotionEligibleAt, pendingFeedback FROM workspace_lineage_entity WHERE id = 'legacy'",
      )) as Array<{ lastMeaningfulActivityAt: string | null; promotionEligibleAt: string | null; pendingFeedback: number }>;
      expect(legacy.lastMeaningfulActivityAt).not.toBeNull();
      expect(legacy.promotionEligibleAt).toBeNull();
      expect(legacy.pendingFeedback).toBe(0);
    } finally {
      await dataSource.destroy();
    }
  });
});
