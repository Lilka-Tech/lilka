import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';

const MIGRATION_ID = '202608250001-project-git-origins';

@Injectable()
export class ProjectGitOriginsMigrationSeed implements OnApplicationBootstrap {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectPinoLogger(ProjectGitOriginsMigrationSeed.name) private readonly logger: PinoLogger,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.migrate();
  }

  private async migrate(): Promise<void> {
    await this.dataSource.query(
      'CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)',
    );
    const table = (await this.dataSource.query("SELECT name FROM sqlite_master WHERE type='table' AND name='project_entity'")) as Array<{ name: string }>;
    if (!table.length) return;
    const applied = (await this.dataSource.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [MIGRATION_ID])) as Array<{ id: string }>;
    if (applied.length) return;
    const existing = new Set(
      ((await this.dataSource.query('PRAGMA table_info("project_entity")')) as Array<{ name: string }>).map((column) => column.name),
    );
    if (!existing.has('gitOrigins')) {
      await this.dataSource.query('ALTER TABLE "project_entity" ADD COLUMN "gitOrigins" TEXT');
    }
    await this.dataSource.query('INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
      MIGRATION_ID,
      JSON.stringify({ kind: 'expand-only', table: 'project_entity', column: 'gitOrigins' }),
    ]);
    this.logger.info('project gitOrigins column ready');
  }
}
