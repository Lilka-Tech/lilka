import { describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { ProviderBillingMigrationSeed } from '@/server/lilka/providers/outbound/seed/provider-billing-migration.seed';

describe('ProviderBillingMigrationSeed', () => {
  it('classifies existing providers, adds pricing columns, and clears local model prices idempotently', async () => {
    const dataSource = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
    try {
      await dataSource.query('CREATE TABLE provider_entity (id varchar PRIMARY KEY, name varchar NOT NULL)');
      await dataSource.query(
        'CREATE TABLE model_entity (id varchar PRIMARY KEY, providerId varchar NOT NULL, pricePerMTokensIn real, pricePerMTokensOut real)',
      );
      await dataSource.query('CREATE TABLE task_entity (id varchar PRIMARY KEY)');
      await dataSource.query("INSERT INTO provider_entity VALUES ('local', 'lmstudio'), ('hosted', 'openai'), ('custom', 'custom-api')");
      await dataSource.query("INSERT INTO model_entity VALUES ('qwen', 'local', 0.425, 2.55), ('gpt', 'hosted', 10, 20)");
      const seed = new ProviderBillingMigrationSeed(dataSource);

      await seed.onModuleInit();
      await seed.onModuleInit();

      const providers = await dataSource.query('SELECT id, billingMode FROM provider_entity ORDER BY id');
      expect(providers).toEqual([
        { id: 'custom', billingMode: 'unknown' },
        { id: 'hosted', billingMode: 'metered' },
        { id: 'local', billingMode: 'local' },
      ]);
      const models = await dataSource.query('SELECT id, pricePerMTokensIn, pricePerMTokensOut, pricePerMTokensCachedIn FROM model_entity ORDER BY id');
      expect(models).toEqual([
        { id: 'gpt', pricePerMTokensIn: 10, pricePerMTokensOut: 20, pricePerMTokensCachedIn: null },
        { id: 'qwen', pricePerMTokensIn: null, pricePerMTokensOut: null, pricePerMTokensCachedIn: null },
      ]);
      const taskColumns = await dataSource.query('PRAGMA table_info("task_entity")');
      expect(taskColumns.some((column: { name: string }) => column.name === 'costStatus')).toBeTrue();
    } finally {
      await dataSource.destroy();
    }
  });
});
