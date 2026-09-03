import { copyFile } from 'node:fs/promises';
import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

export const AGENCY_GRAPH_MIGRATION_ID = '202608310001-remove-step-order';

type LegacyAgency = { id: string; name: string; entryStepId?: string | null };
type LegacyStep = {
  id: string;
  agencyId: string;
  name: string;
  order: number;
  parentId?: string | null;
  agentId?: string | null;
  subAgencyId?: string | null;
  stepKind?: string | null;
  allowedNextStepIds?: string | string[] | null;
};

@Injectable()
export class AgencyGraphMigrationSeed implements OnApplicationBootstrap {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectPinoLogger(AgencyGraphMigrationSeed.name) private readonly logger: PinoLogger,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.dataSource.query(
      'CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)',
    );
    const applied = (await this.dataSource.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [AGENCY_GRAPH_MIGRATION_ID])) as unknown[];
    if (applied.length > 0) return;
    const columns = (await this.dataSource.query('PRAGMA table_info("step_entity")')) as Array<{ name: string }>;
    if (!columns.some(({ name }) => name === 'order')) {
      await this.ensureEntryColumn();
      await this.recordMigration({ alreadyContracted: true });
      return;
    }

    const backupPath = await this.backupDatabase();
    const disconnected: Array<{ agencyId: string; agencyName: string; rootStepIds: string[] }> = [];
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const agencyColumns = (await manager.query('PRAGMA table_info("agency_entity")')) as Array<{ name: string }>;
      if (!agencyColumns.some(({ name }) => name === 'entryStepId')) await manager.query('ALTER TABLE "agency_entity" ADD COLUMN "entryStepId" varchar');
      const agencies = (await manager.query('SELECT id, name, entryStepId FROM "agency_entity"')) as LegacyAgency[];
      const steps = (await manager.query('SELECT * FROM "step_entity"')) as LegacyStep[];
      for (const agency of agencies) {
        const agencySteps = steps.filter((step) => step.agencyId === agency.id);
        const rootSteps = agencySteps.filter((step) => !step.parentId);
        const childParents = new Set(agencySteps.filter((step) => step.parentId && (step.agentId || step.subAgencyId)).map((step) => step.parentId as string));
        const executable = rootSteps.filter(
          (step) => !['final', 'fail'].includes(step.stepKind ?? 'normal') && Boolean(step.agentId || step.subAgencyId || childParents.has(step.id)),
        );
        if (executable.length === 0) continue;
        const executableIds = new Set(executable.map((step) => step.id));
        const targets = new Set(rootSteps.flatMap((step) => this.nextIds(step.allowedNextStepIds).filter((targetId) => executableIds.has(targetId))));
        const roots = executable.filter((step) => !targets.has(step.id));
        const candidates = roots.length > 0 ? roots : executable;
        const ranked = [...candidates].sort((left, right) => {
          const reachDifference = this.reachCount(right, rootSteps) - this.reachCount(left, rootSteps);
          return reachDifference || left.order - right.order || left.id.localeCompare(right.id);
        });
        const entry = ranked[0];
        if (!entry) continue;
        await manager.query('UPDATE "agency_entity" SET "entryStepId" = ? WHERE id = ?', [entry.id, agency.id]);
        if (roots.length !== 1) disconnected.push({ agencyId: agency.id, agencyName: agency.name, rootStepIds: roots.map((step) => step.id) });
      }
      const invalid = (await manager.query(
        `SELECT a.id FROM "agency_entity" a JOIN "step_entity" s ON s.id = a."entryStepId" WHERE s."agencyId" <> a.id OR s."parentId" IS NOT NULL OR s."stepKind" IN ('final','fail')`,
      )) as unknown[];
      if (invalid.length > 0) throw new Error('Agency graph migration produced invalid entryStepId references');
      await manager.query('ALTER TABLE "step_entity" DROP COLUMN "order"');
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        AGENCY_GRAPH_MIGRATION_ID,
        JSON.stringify({ backupPath, disconnected }),
      ]);
    });
    for (const graph of disconnected) {
      this.logger.warn(
        `Agency graph requires repair after order removal: ${graph.agencyName} (${graph.agencyId}); roots=${graph.rootStepIds.join(',') || '[cycle]'}`,
      );
    }
  }

  private nextIds(value: LegacyStep['allowedNextStepIds']): string[] {
    if (Array.isArray(value)) return value;
    if (!value) return [];
    try {
      const parsed = JSON.parse(value) as unknown;
      return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
    } catch {
      return [];
    }
  }

  private reachCount(start: LegacyStep, executable: LegacyStep[]): number {
    const byId = new Map(executable.map((step) => [step.id, step]));
    const reached = new Set<string>();
    const pending = [start.id];
    while (pending.length > 0) {
      const id = pending.pop();
      if (!id || reached.has(id)) continue;
      const step = byId.get(id);
      if (!step) continue;
      reached.add(id);
      for (const targetId of this.nextIds(step.allowedNextStepIds)) if (byId.has(targetId)) pending.push(targetId);
    }
    return reached.size;
  }

  private async ensureEntryColumn(): Promise<void> {
    const columns = (await this.dataSource.query('PRAGMA table_info("agency_entity")')) as Array<{ name: string }>;
    if (!columns.some(({ name }) => name === 'entryStepId')) await this.dataSource.query('ALTER TABLE "agency_entity" ADD COLUMN "entryStepId" varchar');
  }

  private async recordMigration(metadata: Record<string, unknown>): Promise<void> {
    await this.dataSource.query('INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
      AGENCY_GRAPH_MIGRATION_ID,
      JSON.stringify(metadata),
    ]);
  }

  private async backupDatabase(): Promise<string | null> {
    const database = this.dataSource.options.type === 'sqlite' ? this.dataSource.options.database : null;
    if (typeof database !== 'string' || database === ':memory:') return null;
    const backupPath = `${database}.pre-step-order-removal.bak`;
    await copyFile(database, backupPath);
    return backupPath;
  }
}
