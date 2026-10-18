import { DataSource, type DataSourceOptions } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

export const CUSTOM_MODELS_SCHEMA_MIGRATION_ID = '202610180001-custom-model-routes-provider-credentials';

/** Runs before Nest receives the DataSource, so eager providers and lifecycle hooks can query the new columns. */
export async function migrateCustomModelSchema(dataSource: DataSource): Promise<void> {
  if (dataSource.options.type !== 'sqlite') return;
  await runSerializedTransaction(dataSource, async (manager) => {
    const additions = [
      { table: 'model_entity', column: 'executionSequence' },
      { table: 'provider_entity', column: 'credentials' },
    ] as const;
    for (const { table, column } of additions) {
      const columns = (await manager.query(`PRAGMA table_info("${table}")`)) as Array<{ name: string }>;
      // A new installation is created by synchronize during initialize(). Never rebuild an existing table.
      if (columns.length && !columns.some((candidate) => candidate.name === column)) {
        await manager.query(`ALTER TABLE "${table}" ADD COLUMN "${column}" text`);
      }
    }
    await manager.query('CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)');
    await manager.query('INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
      CUSTOM_MODELS_SCHEMA_MIGRATION_ID,
      JSON.stringify({ kind: 'additive', columns: additions, preservesExistingCredentials: true }),
    ]);
  });
}

export async function initializeLilkaDataSource(options?: DataSourceOptions): Promise<DataSource> {
  if (!options) throw new Error('Lilka database options are required');
  const dataSource = await new DataSource(options).initialize();
  try {
    await migrateCustomModelSchema(dataSource);
    return dataSource;
  } catch (error) {
    await dataSource.destroy();
    throw error;
  }
}
