import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

export const TASK_COMMENT_TYPE_REMOVAL_MIGRATION_ID = '202609020001-task-comment-type-removal';

@Injectable()
export class TaskCommentTypeRemovalMigrationSeed implements OnApplicationBootstrap {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.dataSource.query(
      'CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)',
    );
    const applied = (await this.dataSource.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [
      TASK_COMMENT_TYPE_REMOVAL_MIGRATION_ID,
    ])) as unknown[];
    if (applied.length > 0) return;
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const tables = (await manager.query("SELECT name FROM sqlite_master WHERE type='table' AND name='task_comment_entity'")) as Array<{
        name: string;
      }>;
      if (tables.length > 0) {
        const indexes = (await manager.query(
          "SELECT name, sql FROM sqlite_master WHERE type='index' AND tbl_name='task_comment_entity' AND sql LIKE '%type%'",
        )) as Array<{ name: string }>;
        for (const { name } of indexes) {
          if (name.startsWith('sqlite_')) continue;
          await manager.query(`DROP INDEX IF EXISTS "${name.replaceAll('"', '""')}"`);
        }
        const columns = (await manager.query('PRAGMA table_info("task_comment_entity")')) as Array<{ name: string }>;
        if (columns.some(({ name }) => name === 'type')) {
          await manager.query('ALTER TABLE "task_comment_entity" DROP COLUMN "type"');
        }
      }
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        TASK_COMMENT_TYPE_REMOVAL_MIGRATION_ID,
        JSON.stringify({ removedColumn: 'type' }),
      ]);
    });
  }
}
