import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

export const TASK_TRIGGER_EXECUTION_MIGRATION_ID = '202609050001-task-trigger-execution';

@Injectable()
export class TaskTriggerExecutionMigrationSeed implements OnModuleInit {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async onModuleInit(): Promise<void> {
    await this.dataSource.query(
      'CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)',
    );
    const applied = (await this.dataSource.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [TASK_TRIGGER_EXECUTION_MIGRATION_ID])) as unknown[];
    if (applied.length > 0) return;
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const columns = (await manager.query('PRAGMA table_info("task_entity")')) as Array<{ name: string }>;
      if (!columns.some(({ name }) => name === 'triggerExecution')) {
        await manager.query('ALTER TABLE "task_entity" ADD COLUMN "triggerExecution" text');
      }
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        TASK_TRIGGER_EXECUTION_MIGRATION_ID,
        JSON.stringify({ nullable: true, serverAuthored: true }),
      ]);
    });
  }
}
