import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
@Injectable()
export class AgentGenerationModelMigrationSeed implements OnModuleInit {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}
  async onModuleInit(): Promise<void> {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const columns = (await manager.query('PRAGMA table_info("agent_entity")')) as Array<{ name: string }>;
      if (!columns.length) return;
      if (!columns.some((column) => column.name === 'generationModelId'))
        await manager.query('ALTER TABLE agent_entity ADD COLUMN generationModelId varchar REFERENCES model_entity(id) ON DELETE SET NULL');
      await manager.query('CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)');
      await manager.query('INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        '202609300002-agent-generation-model',
        JSON.stringify({ kind: 'schema', field: 'agent.generationModelId', default: null }),
      ]);
    });
  }
}
