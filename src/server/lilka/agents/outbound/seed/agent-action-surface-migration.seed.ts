import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

/** Existing agents retain the documented bounded defaults until explicitly configured. */
@Injectable()
export class AgentActionSurfaceMigrationSeed implements OnModuleInit {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async onModuleInit(): Promise<void> {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const columns = (await manager.query('PRAGMA table_info("agent_entity")')) as Array<{ name: string }>;
      if (!columns.length) return;
      if (!columns.some(({ name }) => name === 'actionSurface')) await manager.query('ALTER TABLE agent_entity ADD COLUMN actionSurface text');
      await manager.query('CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)');
      await manager.query('INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        '202609300001-agent-action-surface',
        JSON.stringify({
          kind: 'schema',
          field: 'agent.actionSurface',
          default: null,
        }),
      ]);
    });
  }
}
