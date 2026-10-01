import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

@Injectable()
export class McpActionSurfaceExpansionMigrationSeed implements OnModuleInit {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async onModuleInit(): Promise<void> {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const columns = (await manager.query('PRAGMA table_info("mcp_entity")')) as Array<{ name: string }>;
      if (!columns.length) return;
      if (!columns.some(({ name }) => name === 'actionSurfaceExpansion')) {
        await manager.query('ALTER TABLE mcp_entity ADD COLUMN actionSurfaceExpansion text');
      }
      await manager.query('CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)');
      await manager.query('INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        '202610010001-mcp-action-surface-expansion',
        JSON.stringify({
          kind: 'schema',
          field: 'mcp.actionSurfaceExpansion',
          default: null,
        }),
      ]);
    });
  }
}
