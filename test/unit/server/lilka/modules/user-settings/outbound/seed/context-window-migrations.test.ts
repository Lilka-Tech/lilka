import { describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { AcpContextWindowMigrationSeed } from '@/server/lilka/acps/outbound/seed/acp-context-window-migration.seed';
import { ContextWindowCapMigrationSeed } from '@/server/lilka/user-settings/outbound/seed/context-window-cap-migration.seed';

describe('context window migrations', () => {
  it('adds nullable settings and ACP observation columns idempotently', async () => {
    const dataSource = new DataSource({ type: 'sqlite', database: ':memory:' });
    await dataSource.initialize();
    try {
      await dataSource.query('CREATE TABLE user_settings_entity (id varchar PRIMARY KEY NOT NULL)');
      await dataSource.query('CREATE TABLE acp_provider_entity (id varchar PRIMARY KEY NOT NULL)');
      const settingsMigration = new ContextWindowCapMigrationSeed(dataSource);
      const acpMigration = new AcpContextWindowMigrationSeed(dataSource);

      await settingsMigration.onModuleInit();
      await acpMigration.onModuleInit();
      await settingsMigration.onModuleInit();
      await acpMigration.onModuleInit();

      const settingsColumns = (await dataSource.query(`PRAGMA table_info('user_settings_entity')`)) as Array<{ name: string }>;
      const acpColumns = (await dataSource.query(`PRAGMA table_info('acp_provider_entity')`)) as Array<{ name: string }>;
      expect(settingsColumns.map((column) => column.name)).toContain('contextWindowCapTokens');
      expect(acpColumns.map((column) => column.name)).toEqual(
        expect.arrayContaining(['lastObservedContextWindow', 'lastObservedContextSignature', 'contextWindowObservedAt']),
      );
      expect(await dataSource.query('SELECT COUNT(*) AS count FROM lilka_schema_migration')).toEqual([{ count: 2 }]);
    } finally {
      await dataSource.destroy();
    }
  });
});
