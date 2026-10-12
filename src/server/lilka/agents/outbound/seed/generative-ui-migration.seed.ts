import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

export const GENERATIVE_UI_MIGRATION_ID = '202610120001-agent-generative-ui-enabled';

@Injectable()
export class GenerativeUiMigrationSeed implements OnModuleInit {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async onModuleInit(): Promise<void> {
    await this.dataSource.query(
      'CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)',
    );
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const columns = (await manager.query('PRAGMA table_info("agent_entity")')) as Array<{ name: string }>;
      if (!columns.length) return;
      if (!columns.some(({ name }) => name === 'generativeUiEnabled')) {
        await manager.query('ALTER TABLE "agent_entity" ADD COLUMN "generativeUiEnabled" boolean NOT NULL DEFAULT (1)');
      }
      await manager.query('UPDATE "agent_entity" SET "generativeUiEnabled" = 1 WHERE "generativeUiEnabled" = 0');
      await manager.query('INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        GENERATIVE_UI_MIGRATION_ID,
        JSON.stringify({ field: 'agent.generativeUiEnabled', default: true, alwaysOn: true }),
      ]);
    });
  }
}
