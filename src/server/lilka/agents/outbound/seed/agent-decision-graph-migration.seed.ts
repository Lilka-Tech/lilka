import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { createSystemOneGraphPreset } from '@/server/lilka/messages/domain/services/system-one-graph-preset';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

const MIGRATION_ID = '202609230001-agent-decision-graph';

@Injectable()
export class AgentDecisionGraphMigrationSeed implements OnModuleInit {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async onModuleInit(): Promise<void> {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const columns = (await manager.query('PRAGMA table_info("agent_entity")')) as Array<{ name: string }>;
      if (!columns.length) return;
      await manager.query('CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)');
      if (!columns.some(({ name }) => name === 'decisionGraph')) {
        await manager.query('ALTER TABLE agent_entity ADD COLUMN decisionGraph text');
      }
      const applied = (await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [MIGRATION_ID])) as Array<{ id: string }>;
      if (applied.length) return;
      await manager.query(
        'UPDATE agent_entity SET decisionGraph = ? WHERE decisionGraph IS NULL AND modelId IN (SELECT id FROM model_entity WHERE interactionKind = ?)',
        [JSON.stringify(createSystemOneGraphPreset()), 'choice'],
      );
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        MIGRATION_ID,
        JSON.stringify({ kind: 'data', field: 'agent.decisionGraph', preset: 'system-one-v1' }),
      ]);
    });
  }
}
