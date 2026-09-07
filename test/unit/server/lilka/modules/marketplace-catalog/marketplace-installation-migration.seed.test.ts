import { afterEach, describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { MarketplaceInstallationMigrationSeed } from '@/server/lilka/marketplace-catalog/outbound/marketplace-installation-migration.seed';

let source: DataSource | null = null;

afterEach(async () => {
  if (source?.isInitialized) await source.destroy();
  source = null;
});

describe('MarketplaceInstallationMigrationSeed', () => {
  it('creates the installation inventory idempotently and keeps one current version per project artifact', async () => {
    source = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
    const migration = new MarketplaceInstallationMigrationSeed(source);
    await migration.onModuleInit();
    await migration.onModuleInit();

    await source.query(
      `INSERT INTO marketplace_installation (id, catalog, artifactType, catalogId, version, digest, projectScope) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ['one', 'public', 'skill', 'skill:test/plan', '1.0.0', 'abc', 'project-1'],
    );
    await expect(
      source.query(`INSERT INTO marketplace_installation (id, catalog, artifactType, catalogId, version, digest, projectScope) VALUES (?, ?, ?, ?, ?, ?, ?)`, [
        'two',
        'public',
        'skill',
        'skill:test/plan',
        '2.0.0',
        'def',
        'project-1',
      ]),
    ).rejects.toThrow();
    const columns = (await source.query(`PRAGMA table_info('marketplace_installation')`)) as Array<{ name: string }>;
    expect(columns.map((column) => column.name)).toContain('digest');
  });
});
