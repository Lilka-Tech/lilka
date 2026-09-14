import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';

const MIGRATION_ID = '202609140003-project-inject-memory-context';

@Injectable()
export class ProjectMemoryInjectionSeed implements OnApplicationBootstrap {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectPinoLogger(ProjectMemoryInjectionSeed.name) private readonly logger: PinoLogger,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.dataSource.query(
      'CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)',
    );
    const table = (await this.dataSource.query("SELECT name FROM sqlite_master WHERE type='table' AND name='project_entity'")) as Array<{ name: string }>;
    if (!table.length) return;
    const columns = new Set(((await this.dataSource.query('PRAGMA table_info("project_entity")')) as Array<{ name: string }>).map((column) => column.name));
    if (!columns.has('injectMemoryContext')) {
      await this.dataSource.query('ALTER TABLE "project_entity" ADD COLUMN "injectMemoryContext" boolean NOT NULL DEFAULT 1');
    }
    await this.dataSource.query('INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
      MIGRATION_ID,
      JSON.stringify({ kind: 'expand-only', table: 'project_entity', column: 'injectMemoryContext', default: true }),
    ]);
    this.logger.info('project injectMemoryContext column ready');
  }
}
