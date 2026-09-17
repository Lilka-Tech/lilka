import { describe, expect, it } from 'bun:test';
import { INTERFACE_LANGUAGE_MIGRATION_ID, InterfaceLanguageMigrationSeed } from '@/server/lilka/user-settings/outbound/seed/interface-language-migration.seed';

describe('InterfaceLanguageMigrationSeed', () => {
  it('adds the persisted interface language with an English default', async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const manager = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes('SELECT id FROM lilka_schema_migration')) return [];
        if (sql.includes('PRAGMA table_info')) return [];
        return [];
      },
    };
    const dataSource = { transaction: async (callback: (value: typeof manager) => Promise<void>) => callback(manager) };

    await new InterfaceLanguageMigrationSeed(dataSource as never).run();

    expect(queries.some(({ sql }) => sql.includes('ADD COLUMN "interfaceLanguage"') && sql.includes("DEFAULT 'en'"))).toBe(true);
    expect(queries.some(({ params }) => params?.[0] === INTERFACE_LANGUAGE_MIGRATION_ID)).toBe(true);
  });
});
