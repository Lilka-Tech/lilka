import { serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource, type QueryRunner } from 'typeorm';

export const MEMORY_SCOPE_V2_MIGRATION_ID = '202608310001-user-project-memory-scopes';

@Injectable()
export class MemoryScopeV2MigrationSeed implements OnModuleInit {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectPinoLogger(MemoryScopeV2MigrationSeed.name) private readonly logger: PinoLogger,
  ) {}

  async onModuleInit(): Promise<void> {
    await serializeDataSourceWrite(this.dataSource, () => this.applyMigration());
  }

  private async applyMigration(): Promise<void> {
    const runner = this.dataSource.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    try {
      await runner.query('CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)');
      const applied = (await runner.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [MEMORY_SCOPE_V2_MIGRATION_ID])) as unknown[];
      if (applied.length) {
        await runner.commitTransaction();
        return;
      }

      await this.addColumn(runner, 'user_settings_entity', 'activeAccountId', 'varchar');
      await this.addColumn(runner, 'message_entity', 'actorUserId', 'varchar');
      for (const table of ['memory_entry_entity', 'memory_profile_entity', 'memory_scope_setting_entity']) {
        if (!(await this.tableExists(runner, table))) continue;
        await runner.query(`DELETE FROM "${table}" WHERE scopeType NOT IN ('user', 'project') OR (scopeType = 'user' AND scopeId IS NULL)`);
      }
      if (await this.tableExists(runner, 'message_entity')) {
        await runner.query('CREATE INDEX IF NOT EXISTS idx_message_actor_user ON message_entity(actorUserId)');
      }
      await runner.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        MEMORY_SCOPE_V2_MIGRATION_ID,
        JSON.stringify({ kind: 'destructive-prelaunch', scopes: ['user', 'project'], accountPartitioned: true }),
      ]);
      await runner.commitTransaction();
      this.logger.info(`Memory scope migration applied: ${MEMORY_SCOPE_V2_MIGRATION_ID}`);
    } catch (error) {
      await runner.rollbackTransaction();
      throw error;
    } finally {
      await runner.release();
    }
  }

  private async tableExists(runner: QueryRunner, table: string): Promise<boolean> {
    const rows = (await runner.query("SELECT name FROM sqlite_master WHERE type='table' AND name=?", [table])) as unknown[];
    return rows.length > 0;
  }

  private async addColumn(runner: QueryRunner, table: string, name: string, definition: string): Promise<void> {
    if (!(await this.tableExists(runner, table))) return;
    const columns = new Set(((await runner.query(`PRAGMA table_info("${table}")`)) as Array<{ name: string }>).map((column) => column.name));
    if (!columns.has(name)) await runner.query(`ALTER TABLE "${table}" ADD COLUMN "${name}" ${definition}`);
  }
}
