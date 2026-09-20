import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

export const IMPROVEMENT_PROPOSAL_SOURCE_MIGRATION_ID = '202608290001-improvement-proposal-source';

@Injectable()
export class ImprovementProposalSourceMigrationSeed implements OnApplicationBootstrap {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectPinoLogger(ImprovementProposalSourceMigrationSeed.name) private readonly logger: PinoLogger,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      await manager.query('CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)');
      const table = (await manager.query("SELECT name FROM sqlite_master WHERE type='table' AND name='improvement_proposal_entity'")) as Array<{
        name: string;
      }>;
      if (!table.length) return;

      const applied = (await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [IMPROVEMENT_PROPOSAL_SOURCE_MIGRATION_ID])) as Array<{
        id: string;
      }>;

      const columns = new Set(
        ((await manager.query('PRAGMA table_info("improvement_proposal_entity")')) as Array<{ name: string }>).map((column) => column.name),
      );
      if (!columns.has('source')) {
        await manager.query('ALTER TABLE "improvement_proposal_entity" ADD COLUMN "source" varchar');
      }
      if (!columns.has('idempotencyKey')) await manager.query('ALTER TABLE improvement_proposal_entity ADD COLUMN idempotencyKey varchar');
      await manager.query(
        'CREATE UNIQUE INDEX IF NOT EXISTS improvement_proposal_idempotency ON improvement_proposal_entity(idempotencyKey) WHERE idempotencyKey IS NOT NULL',
      );
      if (applied.length) return;
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        IMPROVEMENT_PROPOSAL_SOURCE_MIGRATION_ID,
        JSON.stringify({ kind: 'expand-only', table: 'improvement_proposal_entity', column: 'source' }),
      ]);
    });
    this.logger.info('improvement proposal source column ready');
  }
}
