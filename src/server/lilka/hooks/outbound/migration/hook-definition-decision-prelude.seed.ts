import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';

const MIGRATION_ID = '202610122200-hook-definition-decision-prelude';

@Injectable()
export class HookDefinitionDecisionPreludeSeed {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectPinoLogger(HookDefinitionDecisionPreludeSeed.name) private readonly logger: PinoLogger,
  ) {}

  async runBootstrap(): Promise<void> {
    await this.dataSource.query(
      'CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)',
    );
    const table = (await this.dataSource.query("SELECT name FROM sqlite_master WHERE type='table' AND name='hook_definition_entity'")) as Array<{
      name: string;
    }>;
    if (!table.length) return;
    const columns = new Set(
      ((await this.dataSource.query('PRAGMA table_info("hook_definition_entity")')) as Array<{ name: string }>).map((column) => column.name),
    );
    if (!columns.has('decisionPrelude')) {
      await this.dataSource.query('ALTER TABLE "hook_definition_entity" ADD COLUMN "decisionPrelude" text');
    }
    await this.dataSource.query('INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
      MIGRATION_ID,
      JSON.stringify({ kind: 'expand-only', table: 'hook_definition_entity', column: 'decisionPrelude' }),
    ]);
    this.logger.info('hook definition decisionPrelude column ready');
  }
}
