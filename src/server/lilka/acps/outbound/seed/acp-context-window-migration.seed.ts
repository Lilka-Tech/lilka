import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

const MIGRATION_ID = '202609010004-acp-context-window-profile';

@Injectable()
export class AcpContextWindowMigrationSeed implements OnModuleInit {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async onModuleInit(): Promise<void> {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      await manager.query('CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)');
      const applied = (await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [MIGRATION_ID])) as Array<{ id: string }>;
      if (applied.length) return;
      const columns = (await manager.query(`PRAGMA table_info('acp_provider_entity')`)) as Array<{ name: string }>;
      const additions: Array<[string, string]> = [
        ['lastObservedContextWindow', 'integer'],
        ['lastObservedContextSignature', 'varchar'],
        ['contextWindowObservedAt', 'datetime'],
      ];
      for (const [name, type] of additions) {
        if (columns.length && !columns.some((column) => column.name === name)) {
          await manager.query(`ALTER TABLE acp_provider_entity ADD COLUMN ${name} ${type}`);
        }
      }
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        MIGRATION_ID,
        JSON.stringify({ kind: 'schema', fields: additions.map(([name]) => `acp_provider.${name}`) }),
      ]);
    });
  }
}
