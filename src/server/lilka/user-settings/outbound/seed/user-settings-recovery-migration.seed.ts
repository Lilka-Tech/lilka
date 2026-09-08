import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

const MIGRATION_ID = '202609010002-visible-task-recovery-preference';

@Injectable()
export class UserSettingsRecoveryMigrationSeed {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async run(): Promise<void> {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      await manager.query('CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)');
      const applied = (await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [MIGRATION_ID])) as Array<{ id: string }>;
      if (applied.length) return;

      const columns = (await manager.query(`PRAGMA table_info('user_settings_entity')`)) as Array<{ name: string }>;
      if (columns.length && !columns.some((column) => column.name === 'resumeInterruptedTasks')) {
        await manager.query('ALTER TABLE user_settings_entity ADD COLUMN resumeInterruptedTasks boolean NOT NULL DEFAULT 1');
      }
      if (columns.length) await manager.query('UPDATE user_settings_entity SET resumeInterruptedTasks = 1 WHERE resumeInterruptedTasks IS NULL');
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        MIGRATION_ID,
        JSON.stringify({ kind: 'schema', field: 'user_settings.resumeInterruptedTasks', default: true }),
      ]);
    });
  }
}
