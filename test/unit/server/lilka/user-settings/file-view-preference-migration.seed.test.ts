import { describe, expect, it } from 'bun:test';
import {
  FILE_VIEW_PREFERENCE_MIGRATION_ID,
  FileViewPreferenceMigrationSeed,
} from '@/server/lilka/user-settings/outbound/seed/file-view-preference-migration.seed';

type Query = { sql: string; params?: unknown[] };

function buildManager(options: { alreadyApplied?: boolean; existingColumns?: string[] }) {
  const queries: Query[] = [];
  const manager = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (sql.includes('SELECT id FROM lilka_schema_migration')) return options.alreadyApplied ? [{ id: FILE_VIEW_PREFERENCE_MIGRATION_ID }] : [];
      if (sql.includes('PRAGMA table_info')) return (options.existingColumns ?? []).map((name) => ({ name }));
      return [];
    },
  };
  const dataSource = { transaction: async (callback: (value: typeof manager) => Promise<void>) => callback(manager) };
  return { queries, dataSource };
}

describe('FileViewPreferenceMigrationSeed', () => {
  it('adds both columns with a finder default and records the migration id (VIEW-04)', async () => {
    const { queries, dataSource } = buildManager({ existingColumns: [] });

    await new FileViewPreferenceMigrationSeed(dataSource as never).run();

    expect(queries.some(({ sql }) => sql.includes('ADD COLUMN "fileViewPreset"') && sql.includes("DEFAULT 'finder'"))).toBe(true);
    expect(queries.some(({ sql }) => sql.includes('ADD COLUMN "fileViewTypes"'))).toBe(true);
    expect(queries.some(({ params }) => params?.[0] === FILE_VIEW_PREFERENCE_MIGRATION_ID)).toBe(true);
  });

  it('is idempotent: skips all writes when the migration id is already recorded', async () => {
    const { queries, dataSource } = buildManager({ alreadyApplied: true });

    await new FileViewPreferenceMigrationSeed(dataSource as never).run();

    expect(queries.some(({ sql }) => sql.includes('ADD COLUMN'))).toBe(false);
    expect(queries.some(({ sql }) => sql.includes('INSERT INTO lilka_schema_migration'))).toBe(false);
  });

  it('does not re-add a column that already exists', async () => {
    const { queries, dataSource } = buildManager({ existingColumns: ['fileViewPreset', 'fileViewTypes'] });

    await new FileViewPreferenceMigrationSeed(dataSource as never).run();

    expect(queries.some(({ sql }) => sql.includes('ADD COLUMN'))).toBe(false);
    // still records the migration so it is not retried forever
    expect(queries.some(({ params }) => params?.[0] === FILE_VIEW_PREFERENCE_MIGRATION_ID)).toBe(true);
  });
});
