import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource, EntityManager } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

export const FILE_VIEW_PREFERENCE_MIGRATION_ID = '202609180001-file-view-preference';

/**
 * Adds the persisted file-view preference columns (AD-010). Guarded and idempotent:
 * a recorded migration id short-circuits, and each column is only added when absent.
 */
@Injectable()
export class FileViewPreferenceMigrationSeed {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async run(): Promise<void> {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      await manager.query('CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)');
      const applied = (await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [FILE_VIEW_PREFERENCE_MIGRATION_ID])) as unknown[];
      if (applied.length > 0) return;

      await this.addColumnUnlessPresent(manager, 'fileViewPreset', "varchar NOT NULL DEFAULT 'finder'");
      await this.addColumnUnlessPresent(manager, 'fileViewTypes', 'text');
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        FILE_VIEW_PREFERENCE_MIGRATION_ID,
        JSON.stringify({ columns: ['fileViewPreset', 'fileViewTypes'], default: 'finder' }),
      ]);
    });
  }

  private async addColumnUnlessPresent(manager: EntityManager, column: string, definition: string): Promise<void> {
    const columns = (await manager.query('PRAGMA table_info("user_settings_entity")')) as Array<{ name: string }>;
    if (!columns.some((item) => item.name === column)) {
      await manager.query(`ALTER TABLE "user_settings_entity" ADD COLUMN "${column}" ${definition}`);
    }
  }
}
