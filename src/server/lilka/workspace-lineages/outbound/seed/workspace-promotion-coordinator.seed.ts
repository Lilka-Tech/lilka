import { Injectable, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { WorkspaceLineageRepository } from '../../domain/repositories/workspace-lineage.repository';
import { WorkspaceBundlePromotionService } from '../../domain/services/workspace-bundle-promotion.service';
import { WorkspaceLineageService } from '../../domain/services/workspace-lineage.service';

const MIGRATION_ID = '202608200003-workspace-auto-promotion';

/** Owns the durable schema upgrade and periodically reconciles persisted deadlines. */
@Injectable()
export class WorkspacePromotionCoordinatorSeed implements OnApplicationBootstrap, OnApplicationShutdown {
  static readonly RECONCILE_INTERVAL_MS = 30_000;
  private timer: ReturnType<typeof setInterval> | null = null;
  private reconciling = false;

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectPinoLogger(WorkspacePromotionCoordinatorSeed.name) private readonly logger: PinoLogger,
    private readonly workspaces: WorkspaceLineageService,
    readonly _bundlePromotions: WorkspaceBundlePromotionService,
    private readonly lineages: WorkspaceLineageRepository,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.migrate();
    await this.reconcile();
    this.timer = setInterval(() => void this.reconcile(), WorkspacePromotionCoordinatorSeed.RECONCILE_INTERVAL_MS);
    this.timer.unref?.();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private async migrate(): Promise<void> {
    await this.dataSource.query(
      'CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)',
    );
    await this.dataSource.query(`CREATE TABLE IF NOT EXISTS workspace_promotion_lease (
      lockKey text PRIMARY KEY NOT NULL,
      ownerToken text NOT NULL,
      expiresAt integer NOT NULL,
      updatedAt integer NOT NULL
    )`);
    const table = (await this.dataSource.query("SELECT name FROM sqlite_master WHERE type='table' AND name='workspace_lineage_entity'")) as Array<{
      name: string;
    }>;
    if (!table.length) return;
    const applied = (await this.dataSource.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [MIGRATION_ID])) as Array<{ id: string }>;
    if (applied.length) return;
    const existing = new Set(
      ((await this.dataSource.query('PRAGMA table_info("workspace_lineage_entity")')) as Array<{ name: string }>).map((column) => column.name),
    );
    const columns: Array<[string, string]> = [
      ['lastMeaningfulActivityAt', 'datetime'],
      ['promotionEligibleAt', 'datetime'],
      ['pendingFeedback', 'boolean NOT NULL DEFAULT 0'],
      ['promotionError', 'text'],
    ];
    for (const [name, definition] of columns) {
      if (!existing.has(name)) await this.dataSource.query(`ALTER TABLE "workspace_lineage_entity" ADD COLUMN "${name}" ${definition}`);
    }
    await this.dataSource.query(`UPDATE workspace_lineage_entity
        SET lastMeaningfulActivityAt = COALESCE(lastMeaningfulActivityAt, updatedAt)`);
    await this.dataSource.query(
      'CREATE INDEX IF NOT EXISTS idx_workspace_promotion_eligible ON workspace_lineage_entity(status, pendingFeedback, promotionEligibleAt)',
    );
    await this.dataSource.query('INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
      MIGRATION_ID,
      JSON.stringify({ kind: 'expand-only', legacyAutoPromotion: false, table: 'workspace_lineage_entity' }),
    ]);
  }

  private async reconcile(): Promise<void> {
    if (this.reconciling) return;
    this.reconciling = true;
    try {
      const recovered = await this.workspaces.reconcileInterruptedPromotions();
      if (recovered.attempted) {
        this.logger.info(`workspace promotion reconciled interrupted=${recovered.attempted} promoted=${recovered.promoted}`);
      }
      for (const lineage of await this.lineages.findRetentionExpired(new Date())) {
        const result = await this.workspaces.cleanupLineage(lineage.id);
        if (!result.cleaned && result.reason) this.logger.debug(`workspace retention cleanup deferred lineageId="${lineage.id}": ${result.reason}`);
      }
    } catch (error) {
      this.logger.warn(`workspace promotion reconciliation failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      this.reconciling = false;
    }
  }
}
