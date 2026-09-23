import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

const MIGRATION_ID = '202609220003-model-interaction-kind';

@Injectable()
export class ModelInteractionKindMigrationSeed implements OnModuleInit {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async onModuleInit(): Promise<void> {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const columns = (await manager.query('PRAGMA table_info("model_entity")')) as Array<{ name: string }>;
      if (!columns.length) return;
      await manager.query('CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)');
      if (!columns.some(({ name }) => name === 'interactionKind')) {
        await manager.query('ALTER TABLE model_entity ADD COLUMN interactionKind varchar NOT NULL DEFAULT \'generative\'');
      }
      await manager.query('INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        MIGRATION_ID,
        JSON.stringify({ kind: 'schema', field: 'model.interactionKind', default: 'generative' }),
      ]);
    });
  }
}
