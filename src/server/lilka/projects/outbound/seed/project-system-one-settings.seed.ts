import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';

const MIGRATION_ID = '202610122201-project-system-one-settings';

@Injectable()
export class ProjectSystemOneSettingsSeed {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectPinoLogger(ProjectSystemOneSettingsSeed.name) private readonly logger: PinoLogger,
  ) {}

  async runBootstrap(): Promise<void> {
    await this.dataSource.query(
      'CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)',
    );
    const table = (await this.dataSource.query("SELECT name FROM sqlite_master WHERE type='table' AND name='project_entity'")) as Array<{ name: string }>;
    if (!table.length) return;
    const columns = new Set(((await this.dataSource.query('PRAGMA table_info("project_entity")')) as Array<{ name: string }>).map((column) => column.name));
    if (!columns.has('systemOneSettings')) {
      await this.dataSource.query('ALTER TABLE "project_entity" ADD COLUMN "systemOneSettings" text');
    }
    await this.dataSource.query('INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
      MIGRATION_ID,
      JSON.stringify({
        kind: 'expand-only',
        table: 'project_entity',
        column: 'systemOneSettings',
      }),
    ]);
    this.logger.info('project systemOneSettings column ready');
  }
}
